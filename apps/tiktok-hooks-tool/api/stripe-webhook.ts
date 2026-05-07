import Stripe from 'stripe'
import { createClient } from '@supabase/supabase-js'
import type { IncomingMessage, ServerResponse } from 'http'

function text(res: ServerResponse, status: number, body: string) {
  res.statusCode = status
  res.setHeader('Content-Type', 'text/plain')
  res.end(body)
}

async function readRawBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}

export const config = {
  api: {
    bodyParser: false,
  },
}

export default async function handler(
  req: IncomingMessage & { method?: string; headers: Record<string, string | string[] | undefined> },
  res: ServerResponse,
) {
  if (req.method !== 'POST') return text(res, 405, 'method_not_allowed')

  const stripeSecretKey = process.env.STRIPE_SECRET_KEY
  const stripeWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET
  const supabaseUrl = process.env.SUPABASE_URL
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!stripeSecretKey || !stripeWebhookSecret || !supabaseUrl || !supabaseServiceRoleKey) {
    return text(res, 500, 'missing_server_env')
  }

  const stripe = new Stripe(stripeSecretKey, { apiVersion: '2025-02-24.acacia' })
  const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey)

  const signatureHeader = req.headers['stripe-signature']
  const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader
  if (!signature || typeof signature !== 'string') return text(res, 400, 'missing_signature')

  const rawBody = await readRawBody(req)

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, stripeWebhookSecret)
  } catch {
    return text(res, 400, 'invalid_signature')
  }

  const markPaid = async (userId: string, customerId?: string | null, subscriptionId?: string | null) => {
    await supabaseAdmin
      .from('profiles')
      .update({
        is_paid: true,
        stripe_customer_id: customerId ?? undefined,
        stripe_subscription_id: subscriptionId ?? undefined,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId)
  }

  const markUnpaid = async (userId: string) => {
    await supabaseAdmin
      .from('profiles')
      .update({
        is_paid: false,
        stripe_subscription_id: null,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId)
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session
        const userId = (session.metadata?.user_id || session.client_reference_id) as string | undefined
        const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id
        const subscriptionId =
          typeof session.subscription === 'string' ? session.subscription : session.subscription?.id
        if (userId) await markPaid(userId, customerId, subscriptionId)
        break
      }
      case 'customer.subscription.updated':
      case 'customer.subscription.created': {
        const sub = event.data.object as Stripe.Subscription
        const userId = sub.metadata?.user_id
        const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id
        if (userId) {
          const isActive = ['active', 'trialing'].includes(sub.status)
          if (isActive) await markPaid(userId, customerId, sub.id)
          else await markUnpaid(userId)
        }
        break
      }
      case 'customer.subscription.deleted': {
        const sub = event.data.object as Stripe.Subscription
        const userId = sub.metadata?.user_id
        if (userId) await markUnpaid(userId)
        break
      }
      default:
        break
    }
  } catch {
    return text(res, 500, 'webhook_handler_error')
  }

  return text(res, 200, 'ok')
}


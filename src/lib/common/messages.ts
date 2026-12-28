/** What the steps give, in flat fields that a person can choose in the next step. */

export function sentShape(message: Sent) {
  return {
    id: message.id,
    status: message.status,
    channel: message.channel,
    to: message.to,
    subject: message.subject ?? null,
    template: message.template?.name ?? null,
    category: message.category,
    reason: message.reason?.code ?? null,
    reason_message: message.reason?.message ?? null,
    labels: Object.fromEntries((message.tags ?? []).map(({ name, value }) => [name, value])),
    created_at: message.created_at,
    scheduled_at: message.scheduled_at ?? null,
  };
}

/** `text` holds the new words alone, where the old email under them was found. */
export function receivedShape(message: Received) {
  const content = message.content ?? {};
  return {
    id: message.id,
    channel: message.channel,
    from: message.from.address,
    from_name: message.from.name,
    to: message.to.address,
    subject: content.subject ?? null,
    text: content.reply_text || content.text || content.body || message.preview || null,
    answers_message: message.in_reply_to ?? null,
    // A list holds no headers, so there it is not known who wrote the message.
    automatic: message.headers ? isAutomatic(message) : null,
    received_at: message.received_at,
  };
}

export function mailHeader(message: Received, name: string): string | undefined {
  return message.headers?.find((header) => header.name.toLowerCase() === name)?.value;
}

/** Whether a program wrote the email, as an out of office reply. Those get no answer. */
export function isAutomatic(message: Received): boolean {
  return (mailHeader(message, 'auto-submitted') ?? 'no').trim().toLowerCase() !== 'no';
}

export type Sent = {
  id: string;
  status: string;
  channel: string;
  to: string | null;
  subject?: string | null;
  template?: { name: string } | null;
  category: string;
  reason?: { code: string; message: string } | null;
  tags?: { name: string; value: string }[] | null;
  created_at: string;
  scheduled_at?: string | null;
};
export type Received = {
  id: string;
  channel: string;
  from: { address: string | null; name: string | null };
  to: { address: string | null };
  content: { subject?: string; text?: string; reply_text?: string; body?: string } | null;
  preview?: string | null;
  in_reply_to?: string | null;
  headers?: { name: string; value: string }[];
  received_at: string;
};

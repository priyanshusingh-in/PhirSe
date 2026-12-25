/** Recipient ids travel in small groups: fewer queue operations, and each group fits one Worker invocation. */
export interface CampaignMessage {
  recipientIds: string[];
}

const GROUP_SIZE = 10;
/** Cloudflare Queues takes at most 100 messages in one batch. */
const BATCH_SIZE = 100;

export async function enqueue(queue: Queue<CampaignMessage>, recipientIds: string[]): Promise<void> {
  const messages: { body: CampaignMessage }[] = [];
  for (let at = 0; at < recipientIds.length; at += GROUP_SIZE) {
    messages.push({ body: { recipientIds: recipientIds.slice(at, at + GROUP_SIZE) } });
  }
  for (let at = 0; at < messages.length; at += BATCH_SIZE) await queue.sendBatch(messages.slice(at, at + BATCH_SIZE));
}

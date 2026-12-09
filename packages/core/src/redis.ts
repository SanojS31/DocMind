import { Redis } from "ioredis";

export type RedisClient = Redis;

export function createRedis(url: string): RedisClient {
  return new Redis(url, { maxRetriesPerRequest: 2 });
}

export async function pingRedis(client: RedisClient): Promise<void> {
  const reply = await client.ping();
  if (reply !== "PONG") throw new Error("Unexpected Redis reply");
}

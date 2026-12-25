import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import amqp, { type ChannelWrapper } from 'amqp-connection-manager';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { config } from '../config.js';
import { assertTopology, EXCHANGE } from './topology.js';

export type EventHandler = (routingKey: string, body: Record<string, unknown>) => Promise<void>;

@Injectable()
export class RabbitService implements OnModuleDestroy {
  private readonly log = new Logger('Rabbit');
  private readonly conn = amqp.connect([config.amqpUrl]);
  private readonly channel: ChannelWrapper;

  constructor() {
    this.conn.on('disconnect', ({ err }) => this.log.warn(`disconnected: ${err?.message}`));
    this.channel = this.conn.createChannel({ json: true, setup: (ch: ConfirmChannel) => assertTopology(ch) });
  }

  /** Resolves once the broker confirmed the message. */
  publish(routingKey: string, body: object): Promise<boolean> {
    return this.channel.publish(EXCHANGE, routingKey, body, { persistent: true, contentType: 'application/json' });
  }

  consume(queue: string, handler: EventHandler): Promise<void> {
    return this.channel.addSetup(async (ch: ConfirmChannel) => {
      // setups of one channel run in parallel: on a new broker this one would look for the queue before it exists
      await assertTopology(ch);
      await ch.prefetch(10);
      await ch.consume(queue, async (msg: ConsumeMessage | null) => {
        if (!msg) return;
        try {
          await handler(msg.fields.routingKey, JSON.parse(msg.content.toString()));
          ch.ack(msg);
        } catch (e) {
          this.log.error(`${msg.fields.routingKey} handler failed: ${(e as Error).message}`);
          ch.nack(msg, false, false); // -> api.events.dlq; the reaper re-drives the job
        }
      });
    });
  }

  async onModuleDestroy() {
    await this.conn.close();
  }
}

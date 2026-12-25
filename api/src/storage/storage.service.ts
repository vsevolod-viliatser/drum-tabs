import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Client } from 'minio';
import { config } from '../config.js';

const AUDIO_TTL_DAYS = 1; // S3 lifecycle is day-granular; everything under jobs/ is temporary

@Injectable()
export class StorageService implements OnModuleInit {
  private readonly log = new Logger('Storage');
  private readonly client = new Client({ ...config.s3, useSSL: false });

  /** Like the broker topology, bucket setup lives in the api; workers just read and write keys. */
  async onModuleInit() {
    const { bucket } = config.s3;
    if (!(await this.client.bucketExists(bucket))) await this.client.makeBucket(bucket);
    try {
      await this.client.setBucketLifecycle(bucket, {
        Rule: [{ ID: 'expire-job-audio', Status: 'Enabled', Filter: { Prefix: 'jobs/' }, Expiration: { Days: AUDIO_TTL_DAYS } }],
      });
    } catch (e) {
      this.log.warn(`could not set lifecycle rule, audio will not expire: ${(e as Error).message}`);
    }
  }

  async getJson<T>(key: string): Promise<T> {
    const stream = await this.client.getObject(config.s3.bucket, key);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    return JSON.parse(Buffer.concat(chunks).toString()) as T;
  }
}

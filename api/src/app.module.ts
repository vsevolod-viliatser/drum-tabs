import { Module } from '@nestjs/common';
import { dbProvider } from './db/db.js';
import { JobsController } from './jobs/jobs.controller.js';
import { JobsService } from './jobs/jobs.service.js';
import { RabbitService } from './rabbit/rabbit.service.js';
import { StorageService } from './storage/storage.service.js';

@Module({
  controllers: [JobsController],
  providers: [dbProvider, RabbitService, StorageService, JobsService],
})
export class AppModule {}

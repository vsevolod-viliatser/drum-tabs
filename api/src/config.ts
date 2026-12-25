const required = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`missing env ${name}`);
  return v;
};

export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: required('DATABASE_URL'),
  amqpUrl: required('AMQP_URL'),
  s3: {
    endPoint: process.env.S3_HOST ?? 's3',
    port: Number(process.env.S3_PORT ?? 9000),
    accessKey: required('S3_ACCESS_KEY'),
    secretKey: required('S3_SECRET_KEY'),
    bucket: process.env.S3_BUCKET ?? 'drumtabs',
  },
};

// The object store's client (Chapter 36): any S3-compatible store, such as SeaweedFS in Docker,
// Amazon S3 or Google Cloud Storage's XML API. Complete.
import { S3Client, CreateBucketCommand } from '@aws-sdk/client-s3';

export function createS3({
  endpoint = process.env.S3_ENDPOINT ?? 'http://localhost:8333',
  bucket = process.env.S3_BUCKET ?? 'attachments',
  accessKeyId = process.env.S3_ACCESS_KEY ?? 'notesapp',
  secretAccessKey = process.env.S3_SECRET_KEY ?? 'notesapp-secret-key',
  region = process.env.S3_REGION ?? 'us-east-1',
} = {}) {
  const client = new S3Client({
    endpoint,
    region,
    credentials: { accessKeyId, secretAccessKey },
    // Path-style URLs (http://host/bucket/key): a local store has no DNS name per bucket.
    forcePathStyle: true,
    // Since early 2025 the SDK adds a checksum to every request it can, and a presigned URL then
    // carries the checksum of an empty body: the store rejects every part with BadDigest. Ask for
    // checksums only where the API requires them.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  async function ensureBucket() {
    try {
      await client.send(new CreateBucketCommand({ Bucket: bucket }));
    } catch (err) {
      if (err.name !== 'BucketAlreadyOwnedByYou' && err.name !== 'BucketAlreadyExists') throw err;
    }
  }
  return { client, bucket, ensureBucket };
}

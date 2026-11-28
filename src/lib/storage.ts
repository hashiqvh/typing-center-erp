import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
// Uploads live in runtime storage and must not be bundled into deployments.
const root = () =>
  path.resolve(
    /* turbopackIgnore: true */ process.env.PRIVATE_STORAGE_DIR ??
      ".data/uploads",
  );
function client() {
  return new S3Client({
    region: process.env.S3_REGION ?? "auto",
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: true,
  });
}
function local(key: string) {
  if (!/^[a-zA-Z0-9/_-]+$/.test(key) || key.includes(".."))
    throw new Error("Invalid storage key");
  return path.join(/* turbopackIgnore: true */ root(), key);
}
export async function putObject(key: string, bytes: Buffer, mime: string) {
  if (process.env.S3_BUCKET) {
    await client().send(
      new PutObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: key,
        Body: bytes,
        ContentType: mime,
      }),
    );
    return;
  }
  const location = local(key);
  await mkdir(path.dirname(location), { recursive: true });
  await writeFile(location, bytes, { mode: 0o600 });
}
export async function getObject(key: string) {
  if (process.env.S3_BUCKET) {
    const result = await client().send(
      new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }),
    );
    return Buffer.from(await result.Body!.transformToByteArray());
  }
  return readFile(/* turbopackIgnore: true */ local(key));
}
export function fileType(bytes: Buffer) {
  if (bytes.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  if (
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
    return "image/jpeg";
  throw new Error("Only PDF, PNG, and JPEG files are accepted");
}

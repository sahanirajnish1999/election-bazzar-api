import crypto from "crypto";
import fs from "fs";
import path from "path";
import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { IComplaintImageFile } from "../models/Complaint.Schema";

const LOCAL_COMPLAINTS_DIR = path.join(process.cwd(), "uploads", "complaints");

interface S3Config {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  endpoint?: string;
  publicBaseUrl?: string;
  useIamRole: boolean;
}

const getS3Config = (): S3Config | null => {
  const bucket = (process.env.AWS_S3_BUCKET || process.env.S3_BUCKET_NAME || "").trim();
  const region = (process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || "ap-south-1").trim();
  const accessKeyId = (process.env.AWS_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = (process.env.AWS_SECRET_ACCESS_KEY || "").trim();
  const endpoint = (process.env.AWS_S3_ENDPOINT || "").trim() || undefined;
  const publicBaseUrl = (process.env.AWS_S3_PUBLIC_URL || "").trim().replace(/\/+$/, "") || undefined;
  const useIamRole = process.env.AWS_USE_IAM_ROLE === "true";

  if (!bucket) return null;
  if (!useIamRole && (!accessKeyId || !secretAccessKey)) return null;

  return {
    bucket,
    region,
    accessKeyId,
    secretAccessKey,
    endpoint,
    publicBaseUrl,
    useIamRole,
  };
};

let cachedS3Client: S3Client | null = null;
let cachedS3Key = "";

const getS3Client = (config: S3Config): S3Client => {
  const key = `${config.region}:${config.bucket}:${config.accessKeyId}:${config.endpoint || ""}`;
  if (!cachedS3Client || cachedS3Key !== key) {
    cachedS3Client = new S3Client({
      region: config.region,
      ...(config.endpoint ? { endpoint: config.endpoint, forcePathStyle: true } : {}),
      ...(config.useIamRole
        ? {}
        : {
            credentials: {
              accessKeyId: config.accessKeyId,
              secretAccessKey: config.secretAccessKey,
            },
          }),
    });
    cachedS3Key = key;
  }
  return cachedS3Client;
};

const buildS3ObjectUrl = (config: S3Config, key: string): string => {
  if (config.publicBaseUrl) {
    return `${config.publicBaseUrl}/${key}`;
  }
  if (config.endpoint) {
    return `${config.endpoint.replace(/\/+$/, "")}/${config.bucket}/${key}`;
  }
  return `https://${config.bucket}.s3.${config.region}.amazonaws.com/${key}`;
};

const sanitizeFileExtension = (file: Express.Multer.File): string => {
  const ext = path.extname(file.originalname || "").toLowerCase();
  if ([".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(ext)) {
    return ext;
  }
  const mimeToExt: Record<string, string> = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
  };
  return mimeToExt[file.mimetype] || ".jpg";
};

export const uploadComplaintImagesToStorage = async (
  files: Express.Multer.File[],
  options: { complaintId: string; orderNumber: string; baseUrl: string },
): Promise<IComplaintImageFile[]> => {
  if (!files || files.length === 0) return [];

  const s3Config = getS3Config();
  const uploaded: IComplaintImageFile[] = [];

  if (!s3Config) {
    // Store locally in uploads/complaints (same static /uploads pipeline used across the API)
    if (!fs.existsSync(LOCAL_COMPLAINTS_DIR)) {
      fs.mkdirSync(LOCAL_COMPLAINTS_DIR, { recursive: true });
    }

    for (const file of files) {
      const ext = sanitizeFileExtension(file);
      const uniqueName = `${options.complaintId}-${crypto.randomUUID().slice(0, 8)}${ext}`;
      const localPath = path.join(LOCAL_COMPLAINTS_DIR, uniqueName);
      await fs.promises.writeFile(localPath, file.buffer);
      uploaded.push({
        url: `${options.baseUrl}/uploads/complaints/${uniqueName}`,
        key: `uploads/complaints/${uniqueName}`,
        originalName: file.originalname || uniqueName,
        mimetype: file.mimetype,
        size: file.size,
        storageProvider: "local",
      });
    }
    return uploaded;
  }

  const client = getS3Client(s3Config);

  try {
    for (const file of files) {
      const ext = sanitizeFileExtension(file);
      const objectKey = `complaints/${options.orderNumber}/${options.complaintId}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;

      await client.send(
        new PutObjectCommand({
          Bucket: s3Config.bucket,
          Key: objectKey,
          Body: file.buffer,
          ContentType: file.mimetype,
        }),
      );

      uploaded.push({
        url: buildS3ObjectUrl(s3Config, objectKey),
        key: objectKey,
        originalName: file.originalname || path.basename(objectKey),
        mimetype: file.mimetype,
        size: file.size,
        storageProvider: "s3",
      });
    }
    return uploaded;
  } catch (err) {
    // Roll back any objects uploaded before the failure
    await deleteComplaintImagesFromStorage(uploaded);
    throw err;
  }
};

export const deleteComplaintImagesFromStorage = async (
  imageFiles: IComplaintImageFile[],
): Promise<void> => {
  if (!imageFiles || imageFiles.length === 0) return;

  const s3Config = getS3Config();
  const s3Client = s3Config ? getS3Client(s3Config) : null;

  await Promise.all(
    imageFiles.map(async (item) => {
      try {
        if (item.storageProvider === "s3" && s3Client && s3Config) {
          await s3Client.send(
            new DeleteObjectCommand({
              Bucket: s3Config.bucket,
              Key: item.key,
            }),
          );
        } else if (item.storageProvider === "local") {
          const fullPath = path.join(process.cwd(), item.key);
          if (fs.existsSync(fullPath)) {
            await fs.promises.unlink(fullPath);
          }
        }
      } catch (err: any) {
        console.warn(`[Complaint Storage] Failed to delete ${item.key}:`, err?.message || err);
      }
    }),
  );
};

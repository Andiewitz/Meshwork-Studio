import { canvasStorage } from "./db/storage";
import { architectureArtifacts } from "./db/architecture-artifacts";

export async function purgePlans(id: string) {
  const bucket = await canvasStorage.planBucket(id);
  if (bucket && bucket !== process.env.ARTIFACT_S3_BUCKET)
    throw Error("Restore the original plan bucket before cleanup");
  if (
    !process.env.ARTIFACT_S3_BUCKET &&
    process.env.ARTIFACT_STORAGE_NEVER_ENABLED !== "1"
  )
    throw Error("Cannot verify historical plan cleanup without a bucket");
  await architectureArtifacts.purge(id);
  if (
    process.env.ARTIFACT_S3_BUCKET &&
    (await architectureArtifacts.list(id)).length
  )
    throw Error("Plan cleanup not complete");
}

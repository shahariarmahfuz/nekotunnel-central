import { FbDownloaderTool } from "@/features/fb-downloader/FbDownloaderTool";

export default function FacebookDownloaderPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50 sm:text-2xl">
          Facebook Video Downloader
        </h1>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 sm:text-sm">
          Fetch public Facebook videos and reels with direct Low Quality (SD) and High
          Quality (HD) download links
        </p>
      </div>

      <FbDownloaderTool />
    </div>
  );
}

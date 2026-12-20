import { IgDownloaderTool } from "@/features/ig-downloader/IgDownloaderTool";

export default function InstagramDownloaderPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50 sm:text-2xl">
          Instagram Video Downloader
        </h1>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 sm:text-sm">
          Fetch public Instagram reels, videos, and posts with direct HD download links
        </p>
      </div>

      <IgDownloaderTool />
    </div>
  );
}

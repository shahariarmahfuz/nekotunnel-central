import { LiveBoardTool } from "@/features/live-board/LiveBoardTool";

export default function LiveBoardPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
          Live Shared Board
        </h1>
        <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
          Anyone can connect and type live in real time — save snapshots anytime for
          later work
        </p>
      </div>

      <LiveBoardTool />
    </div>
  );
}

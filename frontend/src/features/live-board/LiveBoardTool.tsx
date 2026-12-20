"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  Copy,
  Download,
  FileText,
  Hash,
  Loader2,
  RotateCcw,
  Trash2,
  Upload,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  EmptyState,
  Input,
  Notice,
} from "@/components/ui/primitives";
import type { PublicService } from "@/config/services";
import { formatTime } from "@/lib/api";

type SavedNote = {
  id: string;
  room: string;
  title: string;
  content: string;
  saved_by: string | null;
  created_at: string;
};

type SsePayload =
  | {
      type: "init";
      room: string;
      content: string;
      revision: number;
      last_author: string | null;
      updated_at: string;
      online: number;
    }
  | {
      type: "update";
      room: string;
      content: string;
      revision: number;
      client_id: string;
      author: string | null;
      updated_at: string;
      online: number;
    }
  | {
      type: "presence";
      room: string;
      online: number;
    }
  | {
      type: "notes_changed";
      room: string;
    };

function makeClientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `c-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeRoomInput(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 32);
  return cleaned || "main";
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function LiveBoardTool() {
  const clientIdRef = useRef<string>(makeClientId());
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingFlashRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [room, setRoom] = useState("main");
  const [roomInput, setRoomInput] = useState("main");
  const [author, setAuthor] = useState("");
  const [content, setContent] = useState("");
  const [revision, setRevision] = useState(0);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [remoteEditor, setRemoteEditor] = useState<string | null>(null);
  const [online, setOnline] = useState(1);
  const [connState, setConnState] = useState<"connecting" | "live" | "reconnecting">("connecting");
  const [syncing, setSyncing] = useState(false);
  const [copiedBoard, setCopiedBoard] = useState(false);
  const [copiedRoom, setCopiedRoom] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mono, setMono] = useState(false);

  const [serviceInfo, setServiceInfo] = useState<PublicService | null>(null);
  const [notes, setNotes] = useState<SavedNote[]>([]);
  const [saveTitle, setSaveTitle] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [showSaveBar, setShowSaveBar] = useState(false);

  // Initialize room from URL query param and author from localStorage
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const qRoom = params.get("room");
      if (qRoom) {
        const clean = sanitizeRoomInput(qRoom);
        setRoom(clean);
        setRoomInput(clean);
      }
      const savedName = window.localStorage.getItem("nekotunnel-board-name");
      if (savedName) {
        setAuthor(savedName);
      } else {
        const guest = `Guest-${Math.floor(1000 + Math.random() * 9000)}`;
        setAuthor(guest);
        window.localStorage.setItem("nekotunnel-board-name", guest);
      }
    } catch {
      setAuthor("Guest");
    }
  }, []);

  // Load service status
  useEffect(() => {
    let active = true;
    fetch("/api/services/live-board/status", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setServiceInfo(data as PublicService);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const isDisabled = serviceInfo !== null && !serviceInfo.enabled;

  const loadNotes = useCallback(async (targetRoom: string) => {
    try {
      const res = await fetch(
        `/api/services/live-board/notes?room=${encodeURIComponent(targetRoom)}`,
        { cache: "no-store" },
      );
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      if (Array.isArray(data.notes)) {
        setNotes(data.notes as SavedNote[]);
      }
    } catch {
      // Ignore transient fetch error
    }
  }, []);

  // Subscribe to SSE live stream for active room
  useEffect(() => {
    if (isDisabled) return;

    setConnState("connecting");
    loadNotes(room);

    const es = new EventSource(
      `/api/services/live-board/stream?room=${encodeURIComponent(room)}`,
    );

    es.onopen = () => {
      setConnState("live");
      setError(null);
    };

    es.onmessage = (event) => {
      if (!event.data || event.data === "ping") return;
      try {
        const payload = JSON.parse(event.data) as SsePayload;
        if (payload.type === "init") {
          setContent(payload.content);
          setRevision(payload.revision);
          setLastUpdated(payload.updated_at);
          setOnline(Math.max(1, payload.online));
          setConnState("live");
        } else if (payload.type === "presence") {
          setOnline(Math.max(1, payload.online));
        } else if (payload.type === "notes_changed") {
          loadNotes(room);
        } else if (payload.type === "update") {
          setOnline(Math.max(1, payload.online));
          setRevision(payload.revision);
          setLastUpdated(payload.updated_at);

          if (payload.client_id !== clientIdRef.current) {
            setContent(payload.content);
            setRemoteEditor(payload.author || "Someone");
            if (lastTypingFlashRef.current) {
              clearTimeout(lastTypingFlashRef.current);
            }
            lastTypingFlashRef.current = setTimeout(() => {
              setRemoteEditor(null);
            }, 1800);
          }
        }
      } catch {
        // Ignore malformed event
      }
    };

    es.onerror = () => {
      setConnState("reconnecting");
    };

    return () => {
      es.close();
      if (lastTypingFlashRef.current) {
        clearTimeout(lastTypingFlashRef.current);
      }
    };
  }, [room, isDisabled, loadNotes]);

  // Clean up debounce timer on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const pushUpdate = useCallback(
    async (nextContent: string, targetRoom: string, currentAuthor: string) => {
      setSyncing(true);
      try {
        const res = await fetch("/api/services/live-board/update", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            room: targetRoom,
            content: nextContent,
            client_id: clientIdRef.current,
            author: currentAuthor.trim() || undefined,
          }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setError(data?.detail || "Failed to sync live update.");
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (typeof data.revision === "number") setRevision(data.revision);
        if (data.updated_at) setLastUpdated(data.updated_at);
        if (typeof data.online === "number") setOnline(Math.max(1, data.online));
        setError(null);
      } catch {
        setError("Network error while syncing live board.");
      } finally {
        setSyncing(false);
      }
    },
    [],
  );

  const handleContentChange = (nextValue: string) => {
    setContent(nextValue);
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    debounceRef.current = setTimeout(() => {
      pushUpdate(nextValue, room, author);
    }, 90);
  };

  const handleAuthorChange = (val: string) => {
    setAuthor(val);
    try {
      window.localStorage.setItem("nekotunnel-board-name", val);
    } catch {
      // Ignore storage error
    }
  };

  const handleRoomSwitch = (e: FormEvent) => {
    e.preventDefault();
    const next = sanitizeRoomInput(roomInput);
    setRoomInput(next);
    setRoom(next);
    setNotice(null);
    setError(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (next === "main") url.searchParams.delete("room");
      else url.searchParams.set("room", next);
      window.history.replaceState(null, "", url.toString());
    }
  };

  const handleCopyBoard = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedBoard(true);
      setTimeout(() => setCopiedBoard(false), 1600);
    } catch {
      setError("Could not copy to clipboard.");
    }
  };

  const handleCopyRoomLink = async () => {
    try {
      const url = new URL(window.location.href);
      if (room === "main") url.searchParams.delete("room");
      else url.searchParams.set("room", room);
      await navigator.clipboard.writeText(url.toString());
      setCopiedRoom(true);
      setTimeout(() => setCopiedRoom(false), 1600);
    } catch {
      setError("Could not copy room link.");
    }
  };

  const handleClearBoard = () => {
    if (!content) return;
    setContent("");
    pushUpdate("", room, author);
    setNotice("Board cleared for everyone in this room.");
    setTimeout(() => setNotice(null), 2200);
  };

  const handleSaveNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!content.trim()) {
      setError("Write something on the board before saving.");
      return;
    }
    setSavingNote(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/services/live-board/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          room,
          title: saveTitle.trim() || undefined,
          content,
          saved_by: author.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.detail || "Failed to save note.");
        return;
      }
      setSaveTitle("");
      setShowSaveBar(false);
      setNotice("Saved snapshot to database — available anytime below.");
      loadNotes(room);
    } catch {
      setError("Network error while saving note.");
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteNote = async (id: string) => {
    try {
      const res = await fetch(`/api/services/live-board/notes/${id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setNotes((prev) => prev.filter((n) => n.id !== id));
      }
    } catch {
      setError("Failed to delete note.");
    }
  };

  const handleLoadNote = (note: SavedNote) => {
    setContent(note.content);
    pushUpdate(note.content, room, author);
    setNotice(`Loaded "${note.title}" onto the live board.`);
    setTimeout(() => setNotice(null), 2500);
  };

  const stats = useMemo(() => {
    const chars = content.length;
    const words = content.trim() ? content.trim().split(/\s+/).length : 0;
    return { chars, words };
  }, [content]);

  return (
    <div className="space-y-5">
      {isDisabled && (
        <Notice tone="warning" className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-medium">Live Board is paused</div>
            <p className="mt-0.5 opacity-90">
              {serviceInfo?.maintenance_message ||
                "Live Shared Board is currently disabled for maintenance."}
            </p>
          </div>
        </Notice>
      )}

      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      {/* Controls Strip: Connection Status, Online Count, Name, Room */}
      <Card>
        <CardContent className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                connState === "live"
                  ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300"
              }`}
            >
              {connState === "live" ? (
                <>
                  <Wifi className="size-3" />
                  <span>Live</span>
                </>
              ) : (
                <>
                  <WifiOff className="size-3" />
                  <span>{connState === "connecting" ? "Connecting..." : "Reconnecting..."}</span>
                </>
              )}
            </span>

            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-1 text-[11px] font-medium text-foreground">
              <Users className="size-3 text-muted-foreground" />
              <span className="tabular-nums">{online} online</span>
            </span>

            {remoteEditor && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-700 dark:text-sky-300">
                <span className="size-1.5 animate-pulse rounded-full bg-sky-500" />
                {remoteEditor} is typing
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={author}
              onChange={(e) => handleAuthorChange(e.target.value)}
              placeholder="Your name"
              aria-label="Display name"
              className="h-9 w-32 rounded-xl border border-border bg-background px-2.5 text-xs text-foreground outline-none transition focus:border-foreground"
            />
            <form onSubmit={handleRoomSwitch} className="flex items-center gap-1.5">
              <div className="relative">
                <Hash className="pointer-events-none absolute left-2.5 top-1/2 size-3 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={roomInput}
                  onChange={(e) => setRoomInput(e.target.value)}
                  placeholder="main"
                  aria-label="Room name"
                  className="h-9 w-28 rounded-xl border border-border bg-background pl-6.5 pr-2 font-mono text-xs text-foreground outline-none transition focus:border-foreground"
                />
              </div>
              <Button type="submit" variant="outline" size="sm">
                Join
              </Button>
            </form>
            <Button type="button" variant="ghost" size="sm" onClick={handleCopyRoomLink}>
              {copiedRoom ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
              <span className="hidden sm:inline">{copiedRoom ? "Copied" : "Share"}</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Main Live Input Board */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="font-mono font-medium text-foreground">#{room}</span>
            <span>·</span>
            <span className="tabular-nums">
              {stats.words} words · {stats.chars} chars
            </span>
            {syncing && (
              <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400">
                <Loader2 className="size-3 animate-spin" />
                Syncing
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMono((m) => !m)}
              className={`rounded-lg px-2 py-1 font-mono text-[11px] font-medium transition ${
                mono
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
              title="Toggle monospace font"
            >
              Mono
            </button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isDisabled || !content.trim()}
              onClick={() => setShowSaveBar((s) => !s)}
            >
              <BookmarkPlus className="size-3.5" />
              Save
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={handleCopyBoard}>
              {copiedBoard ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
              {copiedBoard ? "Copied" : "Copy"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!content}
              onClick={() => downloadTextFile(`live-board-${room}.txt`, content)}
            >
              <Download className="size-3.5" />
              <span className="hidden sm:inline">.txt</span>
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={isDisabled || !content}
              onClick={handleClearBoard}
              title="Clear board"
            >
              <RotateCcw className="size-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </Button>
          </div>
        </div>

        {/* Inline Save Snapshot Bar */}
        {showSaveBar && (
          <form
            onSubmit={handleSaveNote}
            className="flex flex-col gap-2 border-b border-border/80 bg-muted/40 px-4 py-3 sm:flex-row sm:items-center"
          >
            <Input
              value={saveTitle}
              onChange={(e) => setSaveTitle(e.target.value)}
              placeholder="Give this note a title (optional)..."
              autoFocus
              className="flex-1"
            />
            <div className="flex items-center gap-2">
              <Button type="submit" disabled={savingNote}>
                {savingNote ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <BookmarkPlus className="size-4" />
                )}
                <span>{savingNote ? "Saving..." : "Save Snapshot"}</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setShowSaveBar(false)}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}

        <textarea
          value={content}
          disabled={isDisabled}
          onChange={(e) => handleContentChange(e.target.value)}
          placeholder="Start typing here — anyone connected to this room sees your text in real time..."
          spellCheck={false}
          className={`min-h-[340px] w-full resize-y bg-transparent p-4 text-sm leading-relaxed text-foreground placeholder-muted-foreground outline-none sm:min-h-[420px] sm:p-5 ${
            mono ? "font-mono text-[13px]" : "font-sans"
          }`}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
          <span>
            Rev #{revision} · {lastUpdated ? `Last synced ${formatTime(lastUpdated)}` : "Ready"}
          </span>
          <span>Auto-persisted to PostgreSQL · Max 200 KB</span>
        </div>
      </Card>

      {/* Saved Notes for Later */}
      <Card className="overflow-hidden">
        <CardHeader
          title={`Saved Notes (${notes.length})`}
          description={`Snapshots saved in room #${room} for later use`}
        />
        {!notes.length ? (
          <EmptyState
            icon={<FileText className="h-4 w-4" />}
            title="No saved notes yet"
            description="Write on the board above and click Save to keep a snapshot here for later."
          />
        ) : (
          <div className="divide-y divide-border/70">
            {notes.map((note) => (
              <div
                key={note.id}
                className="flex flex-col gap-3 p-4 transition-colors hover:bg-muted/30 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {note.title}
                    </span>
                    {note.saved_by && (
                      <StatusBadge status="active" label={note.saved_by} />
                    )}
                    <span className="text-[11px] text-muted-foreground">
                      {formatTime(note.created_at)}
                    </span>
                  </div>
                  <p className="line-clamp-3 whitespace-pre-wrap break-words font-mono text-xs text-muted-foreground">
                    {note.content}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isDisabled}
                    onClick={() => handleLoadNote(note)}
                  >
                    <Upload className="size-3.5" />
                    Load
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      navigator.clipboard.writeText(note.content).catch(() => {});
                      setNotice(`Copied "${note.title}".`);
                      setTimeout(() => setNotice(null), 1800);
                    }}
                  >
                    <Copy className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      downloadTextFile(
                        `${note.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "note"}.txt`,
                        note.content,
                      )
                    }
                  >
                    <Download className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={isDisabled}
                    onClick={() => handleDeleteNote(note.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

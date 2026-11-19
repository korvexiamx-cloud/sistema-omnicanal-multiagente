import { BoardSkeleton } from "@/components/page-skeleton";

export default function Loading() {
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1">
        <BoardSkeleton title="Pipeline" />
      </div>
    </div>
  );
}

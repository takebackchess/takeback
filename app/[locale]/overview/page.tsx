import SeasonSheet from '@/components/overview/SeasonSheet';
import ReturningFlag from '@/components/home/ReturningFlag';

// The overview is the player's season sheet (components/overview); home is today's session (components/home/Session.tsx).
export default function Overview() {
  return (
    <main className="px-4 pb-16 pt-6 sm:px-6 sm:pt-12">
      {/* Overview can be opened before home ever was: keep the returning-player flag in step from here too */}
      <ReturningFlag />
      <SeasonSheet />
    </main>
  );
}

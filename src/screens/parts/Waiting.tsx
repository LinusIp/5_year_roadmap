import { useEffect, useState } from 'react';
import { Button } from '../../ui/Button.tsx';

/** A screen whose data is on its way; after eight seconds it says what may be wrong and offers a reload. */
export function Waiting({ what }: { what: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 8_000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="mt-6">
      <p role="status" className="text-body text-ink2">
        {slow ? what + ' are taking longer than usual. Check your connection, then try again.' : 'Loading ' + what.charAt(0).toLowerCase() + what.slice(1) + '…'}
      </p>
      {slow && (
        <Button className="mt-4" icon="refresh" onClick={() => window.location.reload()}>
          Try again
        </Button>
      )}
    </div>
  );
}

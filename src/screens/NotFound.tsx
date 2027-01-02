import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Header } from '../ui/Header.tsx';
import { Screen } from '../ui/Screen.tsx';

export function NotFound({ path }: { path: string }) {
  return (
    <Screen title="Not found">
      <Header title="Not found" />
      <EmptyState action={<Button variant="filled" size="lg" to="/">Go to Today</Button>}><span className="[overflow-wrap:anywhere]">{'Nothing lives at ' + path + '. The link may be old or cut short.'}</span></EmptyState>
    </Screen>
  );
}

import { useAssistantAccess } from "../../assistant/relay.ts";
import { useFocusPlayer } from "../../lib/focus-player.ts";
import { Link, useLocation } from "../../router/router.tsx";
import { Icon } from "../../ui/Icon.tsx";

/**
 * The assistant, one tap away from every screen: a round chat button at the bottom right, above the tab bar (and
 * above the docked Focus player when it is out). Not on the chat itself or the sign-in page, and only
 * for an account that may use the assistant (its owner, for now).
 */
export function FloatingChat() {
  const { path } = useLocation();
  const player = useFocusPlayer();
  const access = useAssistantAccess();
  if (
    access.state !== "yes" ||
    path.startsWith("/assistant") ||
    path.startsWith("/account")
  )
    return null;
  const docked = player.session !== null && player.docked;
  // Its own labelled landmark: every piece of the page sits in one, so screen readers can jump to it.
  return (
    <nav aria-label="Assistant">
      <Link
        to="/assistant"
        aria-label="Ask Atlas"
        title="Ask Atlas"
        className={
          "fixed right-4 z-20 grid size-14 place-items-center rounded-full bg-[var(--x0)] shadow-[0_10px_28px_-10px_var(--shadow,rgba(0,0,0,.35))] " +
          (docked
            ? "bottom-[calc(68px+16px+16px+232px+env(safe-area-inset-bottom))]"
            : "bottom-[calc(68px+16px+16px+env(safe-area-inset-bottom))]")
        }
        style={{ color: "var(--on-lane)" }}
      >
        <Icon name="chat" size={24} />
      </Link>
    </nav>
  );
}

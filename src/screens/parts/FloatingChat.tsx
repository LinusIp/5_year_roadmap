import { useAssistantAccess } from "../../assistant/relay.ts";
import { useFocusPlayer } from "../../lib/focus-player.ts";
import { Link, useLocation } from "../../router/router.tsx";
import { Icon } from "../../ui/Icon.tsx";

/**
 * The assistant, one tap away from every screen: a round chat button at the bottom right, above the tab bar (and
 * above the docked Focus player when it is out), and under the notices that show there. Not on the chat itself or the sign-in page, and only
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
    <>
      <nav aria-label="Assistant">
        <Link
          to="/assistant"
          aria-label="Ask Atlas"
          title="Ask Atlas"
          className={
            "press btn-fill fixed right-5 z-[15] grid size-14 place-items-center rounded-pill " +
            (docked
              ? "bottom-[calc(var(--tab-bar)+16px+232px)]"
              : "bottom-[calc(var(--tab-bar)+16px)]")
          }
        >
          <Icon name="chat" size={24} />
        </Link>
      </nav>
      {/* Room after the page for the button, so the page's last control scrolls clear of it. */}
      <div aria-hidden="true" className="h-16" />
    </>
  );
}

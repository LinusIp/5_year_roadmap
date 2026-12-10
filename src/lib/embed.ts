/**
 * Atlas inside another page (the website's "Build your own Atlas" shows the assistant in an iframe): the screen
 * draws only itself, with no tab bar and none of the app's notices.
 */
export function embedded(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true; // a cross-origin parent: reading top throws, and that is an embedding too
  }
}

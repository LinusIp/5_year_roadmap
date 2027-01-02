import { useEffect } from 'react';

/**
 * After a form was sent with something wrong: the focus goes to the first field marked invalid, which also scrolls it
 * into view. `problem` is a new object for each attempt, so a second try brings the focus back.
 */
export function useFocusInvalid(problem: object | null): void {
  useEffect(() => {
    if (!problem) return;
    const top = [...document.querySelectorAll<HTMLElement>('dialog[open]')].at(-1) ?? document;
    top.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [problem]);
}

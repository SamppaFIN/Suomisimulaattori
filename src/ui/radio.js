/** Valintaryhmä: yksi painike kerrallaan, nuolinäppäimet siirtävät valintaa. */
export function radioGroup(container, onPick) {
    const buttons = [...container.querySelectorAll('[role=radio]')];
    const mark = (button) => {
        for (const b of buttons) {
            b.setAttribute('aria-checked', b === button);
            b.tabIndex = b === button ? 0 : -1;
        }
    };
    const select = (button) => {
        mark(button);
        onPick(button);
    };
    buttons.forEach((b, i) => {
        b.tabIndex = b.getAttribute('aria-checked') === 'true' ? 0 : -1;
        b.addEventListener('click', () => select(b));
        b.addEventListener('keydown', (e) => {
            const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
            if (!d) return;
            e.preventDefault();
            const next = buttons[(i + d + buttons.length) % buttons.length];
            next.focus();
            select(next);
        });
    });
    return { buttons, mark };
}

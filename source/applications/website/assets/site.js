const buttons = document.querySelectorAll("[data-copy]");
const timers = new WeakMap();

for (const button of buttons) {
	button.addEventListener("click", async () => {
		const value = button.dataset.copy;
		if (!value) return;
		try {
			await navigator.clipboard.writeText(value);
			button.textContent = button.dataset.copiedLabel || "Copied";
			const previous = timers.get(button);
			if (previous) clearTimeout(previous);
			timers.set(button, setTimeout(() => {
				button.textContent = button.dataset.copyLabel || "Copy";
				timers.delete(button);
			}, 1600));
		} catch {
			const target = button.previousElementSibling;
			const selection = window.getSelection();
			if (target && selection) {
				const range = document.createRange();
				range.selectNode(target);
				selection.removeAllRanges();
				selection.addRange(range);
			}
		}
	});
}

const headerMenus = document.querySelectorAll("details.language, details.mobile-menu");

const closeHeaderMenus = () => {
	for (const menu of headerMenus) {
		if (menu.hasAttribute("open")) menu.removeAttribute("open");
	}
};

document.addEventListener("click", (event) => {
	const target = event.target;
	if (!(target instanceof Node)) return;
	for (const menu of headerMenus) {
		if (menu.hasAttribute("open") && !menu.contains(target)) {
			menu.removeAttribute("open");
		}
	}
});

document.addEventListener("keydown", (event) => {
	if (event.key === "Escape") closeHeaderMenus();
});

for (const link of document.querySelectorAll(".mobile-menu a")) {
	link.addEventListener("click", () => link.closest("details")?.removeAttribute("open"));
}

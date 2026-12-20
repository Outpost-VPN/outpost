const buttons = document.querySelectorAll("[data-copy]");

for (const button of buttons) {
	button.addEventListener("click", async () => {
		const value = button.dataset.copy;
		if (!value) return;
		try {
			await navigator.clipboard.writeText(value);
			button.textContent = button.dataset.copiedLabel || "Copied";
			setTimeout(() => { button.textContent = button.dataset.copyLabel || "Copy"; }, 1600);
		} catch {
			const selection = window.getSelection();
			const range = document.createRange();
			range.selectNode(button.previousElementSibling);
			selection.removeAllRanges();
			selection.addRange(range);
		}
	});
}

for (const link of document.querySelectorAll(".mobile-menu a")) {
	link.addEventListener("click", () => link.closest("details")?.removeAttribute("open"));
}

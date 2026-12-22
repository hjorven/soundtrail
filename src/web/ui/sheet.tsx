/**
 * The one menu of the app: period, source and "More" open the same way. On phones it is a sheet
 * at the bottom edge, where the thumb is; with more room it is a small menu at its button.
 * Underneath is a native modal <dialog>: Escape closes it, the page behind it can't be used, and
 * the focus returns to the button.
 */
import {
	type KeyboardEvent,
	type PointerEvent,
	type ReactNode,
	type RefObject,
	useEffect,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { t } from "../../shared/i18n/i18n";
import { Icon } from "./components/icons";
import { useMotion } from "./fx/motion";
import { sheetOpened } from "./route";

/** Room for a menu at its button; a low window (a phone held sideways) gets the sheet as well. */
const AT_BUTTON = "(min-width: 561px) and (min-height: 501px)";
/** Phones, also held sideways, and upright tablets, where Back is a gesture and is expected to close what is open. */
const BACK_CLOSES = "(max-width: 900px), (max-width: 1199px) and (max-height: 500px)";
/** Between the button and its menu, and between the menu and the window's edge. */
const GAP = 6;
/** Pulled down by a third, or flicked at this speed (px per ms), the sheet closes. */
const FLICK = 0.6;

/** Puts the menu under its button (above it when that sits low), along the edge the button is nearer to. */
function place(dialog: HTMLElement, button: DOMRect): void {
	const low = button.top > innerHeight / 2;
	const right = button.left + button.width / 2 > innerWidth / 2;
	const px = (n: number) => `${Math.max(GAP, Math.round(n))}px`;
	dialog.style.inset = [
		low ? "auto" : px(button.bottom + GAP),
		right ? px(innerWidth - button.right) : "auto",
		low ? px(innerHeight - button.top + GAP) : "auto",
		right ? "auto" : px(button.left),
	].join(" ");
	dialog.style.maxHeight = `${Math.round((low ? button.top : innerHeight - button.bottom) - 2 * GAP)}px`;
}

/** Render it while it should be open; `onClose` is called however it closes. */
export function Sheet({
	title,
	note,
	button,
	onClose,
	children,
}: {
	title: string;
	/** A quiet line under the title. */
	note?: string;
	button: RefObject<HTMLElement>;
	onClose: () => void;
	children: ReactNode;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	const titleId = useId();
	const motion = useMotion();
	const [atButton, setAtButton] = useState(() => matchMedia(AT_BUTTON).matches);
	const done = useRef(onClose);
	done.current = onClose;
	// Closed before React takes it away: only then does the browser return the focus.
	const close = useRef(() => {
		if (ref.current?.open) ref.current.close();
		done.current();
	}).current;

	useLayoutEffect(() => {
		const dialog = ref.current;
		if (!dialog) return;
		dialog.showModal();
		// The chosen one first, so the arrow keys go on from there.
		dialog.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
		const release = sheetOpened(close, matchMedia(BACK_CLOSES).matches);
		return () => {
			if (dialog.open) dialog.close();
			release();
		};
	}, [close]);

	useLayoutEffect(() => {
		const fit = () => {
			const dialog = ref.current;
			const rect = button.current?.getBoundingClientRect();
			// Turned to a layout without this button: its menu goes too.
			if (!dialog || !rect?.width) return close();
			const wide = matchMedia(AT_BUTTON).matches;
			setAtButton(wide);
			if (wide) place(dialog, rect);
			else dialog.style.inset = dialog.style.maxHeight = "";
		};
		fit();
		window.addEventListener("resize", fit);
		return () => window.removeEventListener("resize", fit);
	}, [button, close]);

	// Pulling the head down moves the sheet with the finger.
	const pull = useRef<{ y: number; by: number; at: number; speed: number } | null>(null);
	const onPointerDown = (e: PointerEvent<HTMLElement>) => {
		if (atButton || e.button !== 0 || (e.target as Element).closest("button")) return;
		e.currentTarget.setPointerCapture(e.pointerId);
		pull.current = { y: e.clientY, by: 0, at: e.timeStamp, speed: 0 };
	};
	const onPointerMove = (e: PointerEvent<HTMLElement>) => {
		const p = pull.current;
		if (!p || !ref.current) return;
		const by = Math.max(0, e.clientY - p.y);
		if (e.timeStamp > p.at) p.speed = (by - p.by) / (e.timeStamp - p.at);
		p.by = by;
		p.at = e.timeStamp;
		ref.current.style.transform = `translateY(${by}px)`;
	};
	const onPointerEnd = (e: PointerEvent<HTMLElement>) => {
		const p = pull.current;
		const dialog = ref.current;
		pull.current = null;
		if (!p || !dialog) return;
		// Held still before letting go: that is no flick any more.
		const flicked = p.speed > FLICK && e.timeStamp - p.at < 80;
		const closes = e.type === "pointerup" && (p.by > dialog.offsetHeight / 3 || flicked);
		const from = `translateY(${p.by}px)`;
		if (!motion) {
			dialog.style.transform = "";
			if (closes) close();
			return;
		}
		if (!closes) {
			dialog.style.transform = "";
			dialog.animate({ transform: [from, "none"] }, { duration: 180, easing: "ease-out" });
			return;
		}
		dialog.style.transform = "translateY(100%)";
		const out = dialog.animate({ transform: [from, "translateY(100%)"] }, { duration: 160, easing: "ease-out" });
		out.onfinish = close;
	};

	return (
		<dialog
			ref={ref}
			className={`sheet${atButton ? " is-at-button" : ""}`}
			aria-labelledby={titleId}
			onClose={close}
			onClick={(e) => {
				// A click beside it lands on the dialog element too, and so does one on its own padding.
				if (e.target !== ref.current) return;
				const r = ref.current.getBoundingClientRect();
				if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
			}}
		>
			<div
				className="sheet-head"
				onPointerDown={onPointerDown}
				onPointerMove={onPointerMove}
				onPointerUp={onPointerEnd}
				onPointerCancel={onPointerEnd}
			>
				<h2 id={titleId}>{title}</h2>
				<button type="button" className="icon-btn" aria-label={t("Close")} onClick={close}>
					<Icon name="close" size={20} />
				</button>
			</div>
			{note && <p className="sheet-note">{note}</p>}
			{children}
		</dialog>
	);
}

interface PickOption<T extends string> {
	value: T;
	label: string;
	/** Smaller lines under the label. */
	subs?: (string | undefined)[];
}

/**
 * One choice behind a button (APG menu button). Enter, Space and the up and down arrows open it on
 * the chosen item; the arrows, Home and End move; Enter and Space choose; Escape and Tab close.
 */
export function PickMenu<T extends string>({
	title,
	note,
	className,
	value,
	options,
	onPick,
	link,
	children,
}: {
	title: string;
	note?: string;
	/** Of the button. */
	className: string;
	value: T | null;
	options: PickOption<T>[];
	onPick: (value: T) => void;
	/** A last entry that leads to a page. */
	link?: { label: string; onOpen: () => void };
	/** What the button shows; the arrow comes with it. */
	children: ReactNode;
}) {
	const [open, setOpen] = useState(false);
	const button = useRef<HTMLButtonElement>(null);
	const menu = useRef<HTMLDivElement>(null);
	const items = () => [...(menu.current?.querySelectorAll<HTMLElement>("[role^='menuitem']") ?? [])];
	// Nothing chosen (Share shows a whole year): start at the top.
	// biome-ignore lint/correctness/useExhaustiveDependencies: items() reads the menu that just opened
	useEffect(() => {
		if (open && !menu.current?.contains(document.activeElement)) items()[0]?.focus();
	}, [open]);
	const onKey = (e: KeyboardEvent) => {
		const all = items();
		const i = all.indexOf(document.activeElement as HTMLElement);
		const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
		if (to !== undefined) {
			e.preventDefault();
			all[(to + all.length) % all.length]?.focus();
		} else if (e.key === "Tab") menu.current?.closest("dialog")?.close();
	};
	return (
		<>
			<button
				ref={button}
				type="button"
				className={className}
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={() => setOpen(true)}
				onKeyDown={(e) => {
					if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
					e.preventDefault();
					setOpen(true);
				}}
			>
				{children}
				<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
					<path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
				</svg>
			</button>
			{open && (
				<Sheet title={title} note={note} button={button} onClose={() => setOpen(false)}>
					<div className="menu" role="menu" aria-label={title} ref={menu} onKeyDown={onKey}>
						{options.map((o) => (
							<button
								key={o.value}
								type="button"
								role="menuitemradio"
								aria-checked={o.value === value}
								tabIndex={-1}
								className="menu-item"
								onClick={() => {
									menu.current?.closest("dialog")?.close();
									onPick(o.value);
								}}
							>
								{/* Leading check, as in Apple and web menus; an empty slot keeps the names aligned. */}
								<span className="menu-check" aria-hidden="true">
									{o.value === value && <Icon name="check" size={16} />}
								</span>
								<span className="menu-text">
									<span className="menu-name">{o.label}</span>
									{o.subs?.map(
										(sub) =>
											sub && (
												<span key={sub} className="menu-sub">
													{sub}
												</span>
											),
									)}
								</span>
							</button>
						))}
						{link && (
							<>
								<hr className="menu-sep" />
								<button
									type="button"
									role="menuitem"
									tabIndex={-1}
									className="menu-item is-link"
									onClick={() => {
										menu.current?.closest("dialog")?.close();
										link.onOpen();
									}}
								>
									<span className="menu-check" aria-hidden="true" />
									<span className="menu-text">{link.label}</span>
									<Icon name="chevron" size={16} />
								</button>
							</>
						)}
					</div>
				</Sheet>
			)}
		</>
	);
}

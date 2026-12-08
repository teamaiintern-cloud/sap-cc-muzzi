// "View more screenshots" (InteractiveVisual lightbox zoom) on captured
// product pages. sap.com opens the visual's screenshots full size in an
// overlay; this does the same with the images the captured page holds.

const ZOOM = ".InteractiveVisual__lightboxZoom--IA9xF";
const IMAGE = 'img[class*="InteractiveVisual__image"]';
const PLACEHOLDER = /\/assets\/970dcefa23880e53\.png|placeholder/i;

type Slide = { src: string; alt: string };
let overlay: HTMLElement | null = null;
let lastFocus: HTMLElement | null = null;

// The largest rendition in the image's <picture>.
function largest(img: HTMLImageElement) {
  let best = img.currentSrc || img.src;
  let bestWidth = 0;
  img.closest("picture")?.querySelectorAll("source").forEach((source) => {
    const width = Number(source.dataset.width || 0);
    const src = source.srcset.split(",")[0]?.trim().split(/\s+/)[0];
    if (src && width > bestWidth) {
      best = src;
      bestWidth = width;
    }
  });
  return best;
}

function slidesFor(button: HTMLElement): Slide[] {
  let scope: HTMLElement | null = button.parentElement;
  while (scope && !scope.querySelector(IMAGE)) scope = scope.parentElement;
  if (!scope) return [];
  const seen = new Set<string>();
  return [...scope.querySelectorAll<HTMLImageElement>(IMAGE)]
    .filter((img) => !PLACEHOLDER.test(img.src) && !PLACEHOLDER.test(img.alt))
    .map((img) => ({ src: largest(img), alt: img.alt }))
    .filter((slide) => !seen.has(slide.src) && seen.add(slide.src));
}

export function closeLightbox() {
  if (!overlay) return false;
  overlay.remove();
  overlay = null;
  document.documentElement.style.overflow = "";
  lastFocus?.focus({ preventScroll: true });
  return true;
}

function open(slides: Slide[], opener: HTMLElement) {
  closeLightbox();
  lastFocus = opener;
  let index = 0;
  const box = document.createElement("div");
  box.className = "captured-lightbox";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", "Screenshots");
  box.innerHTML = `
    <button type="button" class="captured-lightbox__close" aria-label="Close">✕</button>
    <figure class="captured-lightbox__figure">
      <img class="captured-lightbox__img" alt="">
      <figcaption class="captured-lightbox__caption"></figcaption>
    </figure>
    <button type="button" class="captured-lightbox__nav captured-lightbox__prev" aria-label="Previous screenshot">‹</button>
    <button type="button" class="captured-lightbox__nav captured-lightbox__next" aria-label="Next screenshot">›</button>`;
  const img = box.querySelector<HTMLImageElement>(".captured-lightbox__img")!;
  const caption = box.querySelector<HTMLElement>(".captured-lightbox__caption")!;
  const prev = box.querySelector<HTMLButtonElement>(".captured-lightbox__prev")!;
  const next = box.querySelector<HTMLButtonElement>(".captured-lightbox__next")!;
  const show = () => {
    const slide = slides[index];
    img.src = slide.src;
    img.alt = slide.alt;
    caption.textContent = slides.length > 1 ? `${slide.alt}  (${index + 1} / ${slides.length})` : slide.alt;
  };
  prev.hidden = next.hidden = slides.length < 2;
  prev.addEventListener("click", () => { index = (index - 1 + slides.length) % slides.length; show(); });
  next.addEventListener("click", () => { index = (index + 1) % slides.length; show(); });
  box.querySelector(".captured-lightbox__close")!.addEventListener("click", closeLightbox);
  box.addEventListener("click", (event) => { if (event.target === box) closeLightbox(); });
  box.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft" && slides.length > 1) prev.click();
    if (event.key === "ArrowRight" && slides.length > 1) next.click();
  });
  show();
  document.body.append(box);
  document.documentElement.style.overflow = "hidden";
  overlay = box;
  box.querySelector<HTMLElement>(".captured-lightbox__close")!.focus();
}

// "Enlarge" on an image: the image itself is the button, or a caption button
// sits under it. data-full-src is the lightbox rendition from the page model
// (scripts/fill-missing-images.mjs).
const ENLARGE = 'button[aria-label^="Enlarge"], [class*="Caption__zoomButton"]';

function enlargeSlide(button: HTMLElement): Slide[] {
  const scope = button.closest<HTMLElement>('[class*="ImageContent__root"]') ?? button.parentElement;
  const img = scope?.querySelector<HTMLImageElement>("img");
  if (!img || PLACEHOLDER.test(img.src) || PLACEHOLDER.test(img.alt)) return [];
  return [{ src: img.dataset.fullSrc || largest(img), alt: img.alt }];
}

/** Click on "View more screenshots" or "Enlarge". Returns true when handled. */
export function handleLightboxClick(target: HTMLElement, event: MouseEvent) {
  const enlarge = target.closest<HTMLElement>(ENLARGE);
  const button = enlarge ?? target.closest<HTMLElement>(ZOOM);
  if (!button) return false;
  const slides = enlarge ? enlargeSlide(enlarge) : slidesFor(button);
  if (!slides.length) return false;
  event.preventDefault();
  open(slides, button);
  return true;
}

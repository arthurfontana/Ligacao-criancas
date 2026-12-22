/** Ícones e o rosto do Papai Noel do toque (da referência). Todos decorativos: o botão que os usa tem aria-label. */

export function SantaRosto({ size = 96 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="38" r="15" fill="#fcd9c0" />
      <path d="M14 31 C14 12 46 10 50 31Z" fill="#b5121f" />
      <rect x="13" y="27" width="38" height="8" rx="4" fill="#fff" />
      <path d="M17 41 C17 60 47 60 47 41 C42 50 22 50 17 41Z" fill="#fff" />
      <circle cx="27" cy="37" r="2" fill="#132119" />
      <circle cx="37" cy="37" r="2" fill="#132119" />
      <circle cx="32" cy="42" r="3" fill="#e98b7a" />
    </svg>
  );
}

export function SantaLogo({ size = 60 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="32" fill="#d62839" />
      <circle cx="32" cy="38" r="14" fill="#fcd9c0" />
      <path d="M16 30 C16 16 46 14 48 30Z" fill="#fff" />
      <path d="M18 40 C18 56 46 56 46 40 C42 48 22 48 18 40Z" fill="#fff" />
      <circle cx="27" cy="37" r="2" fill="#132119" />
      <circle cx="37" cy="37" r="2" fill="#132119" />
    </svg>
  );
}

export function IconDesligar({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="#fff" aria-hidden="true">
      <path d="M12 9c-2.2 0-4.3.4-6.2 1.2-.6.3-1 .9-1 1.6v2.1c0 .6.6 1.1 1.2.9l3-1c.5-.2.8-.6.8-1.1v-1.4a12 12 0 0 1 4.4 0v1.4c0 .5.3.9.8 1.1l3 1c.6.2 1.2-.3 1.2-.9v-2.1c0-.7-.4-1.3-1-1.6C16.3 9.4 14.2 9 12 9z" />
    </svg>
  );
}

export function IconVideo({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="#fff" aria-hidden="true">
      <path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11z" />
    </svg>
  );
}

export function IconPontinhos() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="#fff" aria-hidden="true">
      <circle cx="4" cy="10" r="2" />
      <circle cx="10" cy="10" r="2" />
      <circle cx="16" cy="10" r="2" />
    </svg>
  );
}

export function IconMic({ mudo = false, size = 24 }: { mudo?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="#fff" aria-hidden="true">
      <path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-2.1a7 7 0 0 0 6-6.9z" />
      {mudo && <path d="M4 4l16 16" stroke="#ef4444" strokeWidth="2.4" strokeLinecap="round" />}
    </svg>
  );
}

export function IconLapis() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M3 17.3V21h3.7L18 9.7 14.3 6 3 17.3zM20.7 7a1 1 0 0 0 0-1.4l-2.3-2.3a1 1 0 0 0-1.4 0L15.2 5l3.8 3.8L20.7 7z" />
    </svg>
  );
}

export function IconCamera() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M9 3 7.2 5H4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.2L15 3H9zm3 14a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9z" />
    </svg>
  );
}

export function IconSom() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
      <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
    </svg>
  );
}

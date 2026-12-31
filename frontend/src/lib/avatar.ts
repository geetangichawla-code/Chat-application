const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #ea7a52, #c44c2c)',
  'linear-gradient(135deg, #35997b, #165541)',
  'linear-gradient(135deg, #dba647, #b07722)',
  'linear-gradient(135deg, #5484e8, #2d4fa3)',
  'linear-gradient(135deg, #9179d8, #5a43a8)',
  'linear-gradient(135deg, #dc7697, #a83e63)',
  'linear-gradient(135deg, #2fada6, #16726f)',
  'linear-gradient(135deg, #879743, #4e5e23)',
];

export function avatarGradient(seed: number | string): string {
  const text = String(seed);
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length];
}

export function initialOf(name: string | null | undefined): string {
  const first = (name ?? '').trim().charAt(0);
  return (first || '?').toUpperCase();
}

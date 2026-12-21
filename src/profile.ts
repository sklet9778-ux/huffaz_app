export interface Avatar { id: string; symbol: string; label: string }
export interface AvatarGroup { id: string; label: string; avatars: Avatar[] }

/** رموز رمزية محترمة للملف الشخصي — بلا وجوه ولا صور أشخاص. */
export const AVATAR_GROUPS: AvatarGroup[] = [
  { id: 'women', label: 'نساء', avatars: [
    { id: 'women-flower', symbol: '🌸', label: 'زهرة' },
    { id: 'women-moon', symbol: '🌙', label: 'هلال' },
    { id: 'women-tasbih', symbol: '📿', label: 'مسبحة' },
    { id: 'women-leaf', symbol: '🌿', label: 'غصن' },
  ]},
  { id: 'girls', label: 'بنات', avatars: [
    { id: 'girls-ribbon', symbol: '🎀', label: 'شريط' },
    { id: 'girls-tulip', symbol: '🌷', label: 'توليب' },
    { id: 'girls-butterfly', symbol: '🦋', label: 'فراشة' },
    { id: 'girls-star', symbol: '⭐', label: 'نجمة' },
  ]},
  { id: 'youth', label: 'شباب', avatars: [
    { id: 'youth-books', symbol: '📚', label: 'كتب' },
    { id: 'youth-pen', symbol: '🖋️', label: 'قلم' },
    { id: 'youth-compass', symbol: '🧭', label: 'بوصلة' },
    { id: 'youth-lamp', symbol: '🏮', label: 'فانوس' },
  ]},
  { id: 'men', label: 'رجال', avatars: [
    { id: 'men-mosque', symbol: '🕌', label: 'مسجد' },
    { id: 'men-book', symbol: '📖', label: 'كتاب' },
    { id: 'men-kaaba', symbol: '🕋', label: 'الكعبة' },
    { id: 'men-palm', symbol: '🌴', label: 'نخلة' },
  ]},
  { id: 'children', label: 'أطفال', avatars: [
    { id: 'children-bear', symbol: '🧸', label: 'دب صغير' },
    { id: 'children-balloon', symbol: '🎈', label: 'بالون' },
    { id: 'children-rainbow', symbol: '🌈', label: 'قوس قزح' },
    { id: 'children-chick', symbol: '🐣', label: 'كتكوت' },
  ]},
];

export const DEFAULT_AVATAR = 'women-flower';
const ALL = AVATAR_GROUPS.flatMap(g => g.avatars);
export const avatarById = (id?: string): Avatar =>
  ALL.find(a => a.id === id) ?? ALL[0];
export const isAvatarId = (id: unknown): id is string =>
  typeof id === 'string' && ALL.some(a => a.id === id);

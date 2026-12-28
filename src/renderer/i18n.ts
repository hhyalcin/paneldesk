// İki dil: sistem dili Türkçe ise Türkçe, değilse İngilizce. Ana süreç dili setLocale ile verir.
let turkish = typeof window !== 'undefined' && navigator.language.toLowerCase().startsWith('tr');
export const setLocale = (locale: string): void => { turkish = locale.toLowerCase().startsWith('tr'); };
export const t = (en: string, tr: string): string => (turkish ? tr : en);

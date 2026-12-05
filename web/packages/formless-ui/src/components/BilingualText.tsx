export type SupportedLocale = "zh-CN" | "en-US";

export interface I18nText {
  "zh-CN": string;
  "en-US": string;
}

export function resolveI18nText(
  value: I18nText | null | undefined,
  locale: SupportedLocale,
  fallback = "",
): string {
  if (!value) return fallback;
  return value[locale] || value["zh-CN"] || value["en-US"] || fallback;
}

export interface BilingualTextProps {
  value: I18nText | null | undefined;
  locale: SupportedLocale;
  fallback?: string;
  className?: string;
}

export function BilingualText({
  value,
  locale,
  fallback = "",
  className,
}: BilingualTextProps) {
  return <span className={className}>{resolveI18nText(value, locale, fallback)}</span>;
}

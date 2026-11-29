export function modelLogoProvider(model: {
  id?: string;
  name?: string;
  displayName?: string;
  modelProvider: string;
}): string {
  const haystack = `${model.id ?? ""} ${model.name ?? ""} ${model.displayName ?? ""}`;
  return /(?:^|[^a-z])gemini/i.test(haystack) ? "gemini" : model.modelProvider;
}

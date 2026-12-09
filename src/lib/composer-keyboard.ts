export type ComposerSubmitKeyInput = {
  key: string;
  shiftKey: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  nativeEvent?: {
    isComposing?: boolean;
  };
};

export function isComposerSubmitKey(event: ComposerSubmitKeyInput, allowShift = false): boolean {
  return (
    event.key === "Enter" &&
    (!event.shiftKey || (allowShift && !event.altKey)) &&
    !event.isComposing &&
    !event.nativeEvent?.isComposing
  );
}

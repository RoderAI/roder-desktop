import * as React from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { nativeBrowserOverlayRef } from "@/lib/native-browser-overlays";
import { cn } from "@/lib/utils";

export const Dialog = DialogPrimitive.Root;

type DialogTriggerProps = React.ComponentPropsWithoutRef<typeof DialogPrimitive.Trigger> & {
  asChild?: boolean;
};

export function DialogTrigger({
  asChild = false,
  children,
  ref,
  ...props
}: DialogTriggerProps & { ref?: React.Ref<HTMLButtonElement> }): React.JSX.Element {
  if (asChild && React.isValidElement(children)) {
    return <DialogPrimitive.Trigger ref={ref} render={children} {...props} />;
  }

  return (
    <DialogPrimitive.Trigger ref={ref} {...props}>
      {children}
    </DialogPrimitive.Trigger>
  );
}

export const DialogClose = DialogPrimitive.Close;

export function DialogContent({
  children,
  className,
  ref,
  showCloseButton = true,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Popup> & {
  showCloseButton?: boolean;
} & { ref?: React.Ref<React.ElementRef<typeof DialogPrimitive.Popup>> }): React.JSX.Element {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop
        ref={nativeBrowserOverlayRef}
        className="dialog-backdrop fixed inset-0 z-50 bg-background/70"
      />
      <DialogPrimitive.Popup
        ref={ref}
        className={cn(
          "dialog-popup fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100vh-theme(spacing.12))] w-full max-w-lg flex-col gap-3 overflow-y-auto rounded-lg bg-popover p-4 text-base text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none",
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            className="absolute right-2 top-2 inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Close"
          >
            <X className="size-4" />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return <div className={cn("flex flex-col gap-1 pr-7", className)} {...props} />;
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return <div className={cn("flex justify-end gap-1.5", className)} {...props} />;
}

export function DialogTitle({
  className,
  ref,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title> & {
  ref?: React.Ref<React.ElementRef<typeof DialogPrimitive.Title>>;
}): React.JSX.Element {
  return <DialogPrimitive.Title ref={ref} className={cn("font-medium text-foreground", className)} {...props} />;
}

export function DialogDescription({
  className,
  ref,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description> & {
  ref?: React.Ref<React.ElementRef<typeof DialogPrimitive.Description>>;
}): React.JSX.Element {
  return (
    <DialogPrimitive.Description ref={ref} className={cn("leading-5 text-muted-foreground", className)} {...props} />
  );
}

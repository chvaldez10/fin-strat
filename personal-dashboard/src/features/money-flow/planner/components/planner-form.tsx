"use client";
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { errorMessage } from "../use-planner";
import { useCanvasWriteContext } from "./planner-write-context";
import { withWorkspaceAccess } from "../../persistence/workspace-write-access";
import { usePendingAction } from "@/hooks/use-pending-action";

export const selectClass =
  "min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
function PlannerSheetFrame({
  open = true,
  onDismiss,
  returnFocus,
  children,
}: Readonly<{
  open?: boolean;
  onDismiss: () => void;
  returnFocus?: HTMLElement;
  children: ReactNode;
}>) {
  const isOpen = useRef(open);
  useLayoutEffect(() => {
    isOpen.current = open;
  }, [open]);
  return (
    <Sheet
      open={open}
      onOpenChange={(open) => {
        if (!open) onDismiss();
      }}
    >
      <SheetContent
        className="w-full gap-0 [--sheet-enter-duration:220ms] [--sheet-exit-duration:180ms] sm:max-w-lg"
        onCloseAutoFocus={
          returnFocus &&
          ((event) => {
            if (!isOpen.current && returnFocus.isConnected) {
              event.preventDefault();
              returnFocus.focus({ preventScroll: true });
            }
          })
        }
      >
        {children}
      </SheetContent>
    </Sheet>
  );
}

const SheetHostContext = createContext<
  ((dismiss: () => void) => () => void) | null
>(null);

/** Keeps the portal and backdrop open while its active PlannerSheet changes. */
export function PlannerSheetHost({
  open,
  returnFocus,
  children,
}: Readonly<{
  open: boolean;
  returnFocus?: HTMLElement;
  children: ReactNode;
}>) {
  const dismiss = useRef<(() => void) | null>(null);
  const registerDismiss = useCallback((handler: () => void) => {
    dismiss.current = handler;
    return () => {
      if (dismiss.current === handler) dismiss.current = null;
    };
  }, []);
  return (
    <PlannerSheetFrame
      open={open}
      returnFocus={returnFocus}
      onDismiss={() => dismiss.current?.()}
    >
      <SheetHostContext value={registerDismiss}>{children}</SheetHostContext>
    </PlannerSheetFrame>
  );
}

export function PlannerSheet({
  title,
  description,
  onClose,
  pending = false,
  active = true,
  toolbar,
  scrollRef,
  children,
}: Readonly<{
  title: string;
  description: string;
  onClose: () => void;
  pending?: boolean;
  active?: boolean;
  toolbar?: ReactNode;
  scrollRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}>) {
  const registerDismiss = useContext(SheetHostContext);
  const titleRef = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (!registerDismiss || !active) return;
    return registerDismiss(() => {
      if (!pending) onClose();
    });
  }, [registerDismiss, active, onClose, pending]);
  useLayoutEffect(() => {
    if (registerDismiss && active)
      titleRef.current?.focus({ preventScroll: true });
  }, [registerDismiss, active]);
  const contents = (
    <>
      {active && (
        <SheetHeader className="shrink-0 border-b border-border pr-12">
          <SheetTitle
            ref={titleRef}
            tabIndex={registerDismiss ? -1 : undefined}
          >
            {title}
          </SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
      )}
      {toolbar && (
        <div hidden={!active} className="shrink-0">
          {toolbar}
        </div>
      )}
      <div
        ref={scrollRef}
        hidden={!active}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5"
      >
        {children}
      </div>
    </>
  );
  return registerDismiss ? (
    contents
  ) : (
    <PlannerSheetFrame
      onDismiss={() => {
        if (!pending) onClose();
      }}
    >
      {contents}
    </PlannerSheetFrame>
  );
}
export function usePlannerAction() {
  const canvas = useCanvasWriteContext();
  const { pending: busy, run } = usePendingAction();
  const [error, setError] = useState("");
  return {
    busy,
    error,
    run: (work: () => Promise<unknown>, done?: () => void) =>
      run(async () => {
        setError("");
        try {
          await (canvas ? withWorkspaceAccess(canvas.access, work) : work());
          done?.();
        } catch (cause) {
          setError(errorMessage(cause));
        }
      }),
  };
}
export function FormError({ message }: Readonly<{ message: string }>) {
  return message ? (
    <p role="alert" className="text-sm text-destructive">
      {message}
    </p>
  ) : null;
}

"use client";

import { motion } from "motion/react";
import {
  forwardRef,
  type HTMLAttributes,
  type ReactNode,
  useCallback,
  useId,
  useState,
} from "react";
import { SPRING_LAYOUT } from "@/components/ui/animated-sidebar-utils/ease";
import { cn } from "@/lib/utils";

interface SharedLayoutBgProps extends HTMLAttributes<HTMLElement> {
  as?: "div" | "ul" | "nav";
  children?: ReactNode;
  inset?: number;
  pillClassName?: string;
  pillContainerClassName?: string;
}

export const SharedLayoutBg = forwardRef<HTMLElement, SharedLayoutBgProps>(
  function SharedLayoutBg(
    {
      as = "ul",
      children,
      className,
      inset = 0,
      onMouseLeave,
      onMouseMove,
      pillClassName,
      pillContainerClassName,
      ...props
    },
    forwardedRef,
  ) {
    const id = useId();
    const [hoverRect, setHoverRect] = useState<{
      top: number;
      height: number;
    } | null>(null);

    const handleMouseMove = useCallback(
      (event: React.MouseEvent<HTMLElement>) => {
        onMouseMove?.(event);
        const container = event.currentTarget;
        const target = (event.target as HTMLElement | null)?.closest<HTMLElement>(
          "[data-slot='sidebar-menu-item']",
        );
        if (!target || !container.contains(target)) {
          setHoverRect(null);
          return;
        }
        const button =
          target.querySelector<HTMLElement>("a, button") ?? target;
        const containerRect = container.getBoundingClientRect();
        const buttonRect = button.getBoundingClientRect();
        setHoverRect({
          top: buttonRect.top - containerRect.top + inset,
          height: Math.max(0, buttonRect.height - inset * 2),
        });
      },
      [inset, onMouseMove],
    );

    const handleMouseLeave = useCallback(
      (event: React.MouseEvent<HTMLElement>) => {
        onMouseLeave?.(event);
        setHoverRect(null);
      },
      [onMouseLeave],
    );

    const Comp = as;

    return (
      <Comp
        {...(props as HTMLAttributes<never>)}
        ref={forwardedRef as React.Ref<never>}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        className={cn("relative", className)}
      >
        {hoverRect ? (
          <motion.span
            layoutId={`${id}-hover-bg`}
            aria-hidden="true"
            initial={{ opacity: 0, top: hoverRect.top, height: hoverRect.height }}
            animate={{ opacity: 1, top: hoverRect.top, height: hoverRect.height }}
            exit={{ opacity: 0 }}
            transition={SPRING_LAYOUT}
            className={cn(
              "pointer-events-none absolute inset-x-0 z-0",
              pillContainerClassName,
              pillClassName,
            )}
          />
        ) : null}
        {children}
      </Comp>
    );
  },
);

// Frozen shared primitive for the UX-14 extraction contract; UX-07b changes the live primitive in parallel.
import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Loader2 } from "lucide-react"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        primary:
          "bg-[var(--vivid-tangerine)] text-white shadow-[0_10px_30px_rgba(255,125,0,0.22)] hover:bg-[#e67200] focus-visible:ring-[var(--vivid-tangerine)]/30",
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary/80",
        outline:
          "border-border bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "border-border/80 bg-white text-[var(--ink-black)] shadow-sm hover:bg-muted/70 aria-expanded:bg-muted aria-expanded:text-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        danger:
          "border-red-200 bg-red-50 text-red-700 hover:bg-red-100 focus-visible:border-red-200 focus-visible:ring-red-200/50",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
        link: "text-primary underline-offset-4 hover:underline",
        accent: "bg-[#15616d] text-white hover:bg-[#104d56] focus-visible:ring-[#15616d]/30",
      },
      size: {
        default:
          "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        md: "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  }
)

function LoadingSpinner() {
  return (
    <Loader2
      aria-hidden="true"
      className="animate-spin"
      data-testid="button-loading-spinner"
    />
  )
}

type SlottedChildProps = {
  children?: React.ReactNode
  onClick?: React.MouseEventHandler
  disabled?: boolean
  tabIndex?: number
  "aria-busy"?: boolean | "true" | "false"
  "aria-disabled"?: boolean | "true" | "false"
}

type ButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
    loading?: boolean
  }

function isFragmentElement(element: React.ReactElement): boolean {
  return element.type === React.Fragment
}

/** Validates the asChild host element; exported for unit tests. */
function resolveAsChildElement(
  children: React.ReactNode
): React.ReactElement<SlottedChildProps> {
  if (!React.isValidElement<SlottedChildProps>(children)) {
    throw new Error("Button asChild expects a single React element child.")
  }
  if (isFragmentElement(children)) {
    throw new Error(
      "Button asChild does not support React.Fragment. Pass a single host element (e.g. <a> or <button>)."
    )
  }
  return children
}

function Button({
  className,
  variant = "primary",
  size = "default",
  asChild = false,
  loading = false,
  disabled,
  children,
  onClick,
  "aria-busy": ariaBusy,
  "aria-disabled": ariaDisabled,
  ...props
}: ButtonProps) {
  const isDisabled = Boolean(disabled || loading)
  const resolvedAriaBusy = loading ? true : ariaBusy
  const resolvedAriaDisabled = isDisabled ? true : ariaDisabled
  const classes = cn(
    buttonVariants({ variant, size, className }),
    asChild && isDisabled && "pointer-events-none opacity-50"
  )

  if (asChild) {
    const slotted = resolveAsChildElement(children)
    const hostIsNativeButton = slotted.type === "button"
    return (
      <Slot.Root
        data-slot="button"
        data-size={size}
        data-variant={variant}
        className={classes}
        {...props}
      >
        {React.cloneElement(slotted, {
          ...(hostIsNativeButton
            ? { disabled: isDisabled ? true : slotted.props.disabled }
            : {}),
          "aria-disabled": isDisabled
            ? true
            : (ariaDisabled ?? slotted.props["aria-disabled"]),
          "aria-busy": loading
            ? true
            : (ariaBusy ?? slotted.props["aria-busy"]),
          tabIndex: isDisabled ? -1 : slotted.props.tabIndex,
          onClick: (event: React.MouseEvent) => {
            if (isDisabled) {
              event.preventDefault()
              event.stopPropagation()
              return
            }
            slotted.props.onClick?.(event)
            onClick?.(event as React.MouseEvent<HTMLButtonElement>)
          },
          children: loading ? (
            <>
              <LoadingSpinner />
              {slotted.props.children}
            </>
          ) : (
            slotted.props.children
          ),
        })}
      </Slot.Root>
    )
  }

  return (
    <button
      data-slot="button"
      data-size={size}
      data-variant={variant}
      className={classes}
      {...props}
      disabled={isDisabled}
      aria-busy={resolvedAriaBusy}
      aria-disabled={resolvedAriaDisabled}
      onClick={onClick}
    >
      {loading ? <LoadingSpinner /> : null}
      {children}
    </button>
  )
}

export { Button, buttonVariants, resolveAsChildElement }

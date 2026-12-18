import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Loader2 } from "lucide-react"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

const primaryClasses = "bg-rs-action text-rs-on-action not-disabled:not-aria-disabled:hover:bg-rs-action-hover"
const secondaryClasses = "border-rs-line-strong bg-rs-surface text-rs-ink not-disabled:not-aria-disabled:hover:bg-rs-sunken"
const dangerClasses = "border-rs-danger bg-rs-danger-soft text-rs-danger"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-control border border-transparent bg-clip-padding text-rs-md font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rs-action active:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-rs-danger [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        primary: primaryClasses,
        secondary: secondaryClasses,
        ghost: "text-rs-ink not-disabled:not-aria-disabled:hover:bg-rs-ink/5",
        danger: dangerClasses,
        /** @deprecated Use primary; kept for existing callers. */
        accent: primaryClasses,
        default: primaryClasses,
        outline: secondaryClasses,
        destructive: dangerClasses,
        link: "text-rs-action underline-offset-4 not-disabled:not-aria-disabled:hover:underline",
      },
      size: {
        default:
          "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        md: "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-control px-2 text-rs-xs in-data-[slot=button-group]:rounded-control has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-control px-2.5 text-rs-sm in-data-[slot=button-group]:rounded-control has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-control in-data-[slot=button-group]:rounded-control [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-control in-data-[slot=button-group]:rounded-control",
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

export interface SelectMenuOption {
  value: string;
  label: string;
  title?: string;
  detail?: number | string;
  /** Set code to draw a set symbol beside the label (printing/set pickers). */
  iconCode?: string | null;
  /** A shorter label for the closed button, when the menu's label carries more than fits. */
  buttonLabel?: string;
  /** A quieter word before the closed button's label, e.g. "To" in "To Main". */
  buttonPrefix?: string;
}

import React from "react";

interface PickupIconProps {
  className?: string;
}

/** Minimal geometric humbucker pickup icon for guitar/rig rows. */
export const PickupIcon: React.FC<PickupIconProps> = ({ className = "w-4 h-4" }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.65"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="3" y="5" width="18" height="14" rx="3" />
    <line x1="3" y1="12" x2="21" y2="12" />
    <circle cx="8" cy="8.5" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="12" cy="8.5" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="16" cy="8.5" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="8" cy="15.5" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="12" cy="15.5" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="16" cy="15.5" r="0.9" fill="currentColor" stroke="none" />
  </svg>
);

import React, { useState } from "react";

interface AvatarBadgeProps {
  src?: string | null;
  name?: string | null;
  sizeClass?: string;
}

export const AvatarBadge: React.FC<AvatarBadgeProps> = ({
  src,
  name,
  sizeClass = "w-4 h-4 text-[9px]",
}) => {
  const [failed, setFailed] = useState(false);
  const initial = (name?.trim()?.[0] || "G").toUpperCase();

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name || "User"}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${sizeClass} rounded-full object-cover shrink-0 border border-white/15`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${sizeClass} rounded-full bg-[#253042] border border-white/15 text-[#CBD5E1] font-semibold inline-flex items-center justify-center shrink-0`}
    >
      {initial}
    </span>
  );
};

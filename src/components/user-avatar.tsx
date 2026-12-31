"use client";

import { getFirstInitial } from "@/lib/profile-photo";

type UserAvatarProps = {
  name?: string;
  email?: string | null;
  photoUrl?: string | null;
  sizeClass?: string;
  textClass?: string;
};

export function UserAvatar({
  name,
  email,
  photoUrl,
  sizeClass = "h-10 w-10",
  textClass = "text-sm",
}: UserAvatarProps) {
  const initial = getFirstInitial(name, email);

  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt={name || "Profile"}
        className={`${sizeClass} shrink-0 rounded-full border border-rose-500/40 object-cover`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} ${textClass} flex shrink-0 items-center justify-center rounded-full bg-rose-600 font-bold text-white`}
    >
      {initial}
    </div>
  );
}

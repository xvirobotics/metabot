import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Merge conditional class names; twMerge keeps tailwind-merge semantics
    for future utility classes while passing CSS-module hashes through. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

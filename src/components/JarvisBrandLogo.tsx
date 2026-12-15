import React from 'react';
import logoDark from '../assets/images/jee_jarvis_logo_dark.png';
import logoLight from '../assets/images/jee_jarvis_logo_light_1797337451695.jpg';

export interface JarvisBrandLogoProps {
  alt?: string;
  className?: string;
  themeMode?: 'auto' | 'light' | 'dark';
}

/**
 * Theme-adaptive JEE JARVIS logo.
 * - Day (light) mode: renders the pure-white-background, zero-black logo variant.
 * - Night (dark) mode: renders the glowing obsidian/black-background logo variant.
 */
export const JarvisBrandLogo: React.FC<JarvisBrandLogoProps> = ({
  alt = 'JEE JARVIS Logo',
  className = 'w-8 h-8 rounded-lg object-cover shrink-0',
  themeMode = 'auto',
}) => {
  if (themeMode === 'light') {
    return (
      <img
        src={logoLight}
        alt={alt}
        referrerPolicy="no-referrer"
        className={`bg-white ${className}`}
      />
    );
  }

  if (themeMode === 'dark') {
    return (
      <img
        src={logoDark}
        alt={alt}
        referrerPolicy="no-referrer"
        className={`bg-black ${className}`}
      />
    );
  }

  return (
    <>
      <img
        src={logoLight}
        alt={alt}
        referrerPolicy="no-referrer"
        className={`block dark:hidden bg-white ${className}`}
      />
      <img
        src={logoDark}
        alt={alt}
        referrerPolicy="no-referrer"
        className={`hidden dark:block bg-black ${className}`}
      />
    </>
  );
};

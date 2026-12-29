import React from 'react';
import { NavLink } from 'react-router-dom';
import { ChartPieSlice, Link as LinkIcon, Users, Buildings, PaperPlaneTilt } from 'phosphor-react';

// Mobile tabs mirror the primary authenticated routes. Send took the slot of the
// Family "coming soon" placeholder (Family is still listed in the desktop sidebar).
const NAV = [
  { to: '/dashboard',  icon: ChartPieSlice, label: 'Home' },
  { to: '/pools',      icon: Users,         label: 'Pools' },
  { to: '/send',       icon: PaperPlaneTilt, label: 'Send' },
  { to: '/payment-links', icon: LinkIcon,   label: 'Links' },
  { to: '/enterprise', icon: Buildings,     label: 'Business' },
];

/**
 * Renders the fixed mobile navigation for authenticated pages.
 * Steps: map each item to a disabled placeholder or route-aware link, then
 * apply active/inactive styling so the selected section is easy to identify.
 */
export default function MobileNav() {
  return (
    <nav aria-label="Primary navigation" style={{
      position: 'fixed', bottom: 0, left: 0, right: 0, height: 64,
      background: 'var(--bg-2)', borderTop: '1px solid var(--border)',
      display: 'flex', alignItems: 'stretch', zIndex: 100,
    }}>
      {NAV.map(({ to, icon: Icon, label, comingSoon }) => (
        comingSoon ? (
          <div
            key={label}
            style={{
              flex: 1, display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center', gap: '0.2rem',
              color: 'var(--text-3)',
              fontSize: '0.65rem',
              fontFamily: 'var(--font-display)', fontWeight: 500,
              minHeight: 44, cursor: 'not-allowed', opacity: 0.5,
            }}
            title={`${label} · Coming soon`}
          >
            <Icon size={20} weight="regular" />
            {label}
          </div>
        ) : (
          <NavLink
            key={to} to={to}
            style={({ isActive }) => ({
              flex: 1, display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center', gap: '0.2rem',
              color: isActive ? 'var(--teal)' : 'var(--text-3)',
              textDecoration: 'none', fontSize: '0.65rem',
              fontFamily: 'var(--font-display)', fontWeight: 500,
              transition: 'var(--trans-fast)',
              minHeight: 44,
            })}
          >
            {({ isActive }) => (
              <>
                <Icon size={20} weight={isActive ? 'fill' : 'regular'} />
                {label}
              </>
            )}
          </NavLink>
        )
      ))}
    </nav>
  );
}

/* eslint-disable @next/next/no-img-element -- country flags and maps are SAP-hosted images */
"use client";

import { useMemo, useState } from "react";
import { useLocale } from "@/components/LocaleProvider";
import { SELECTOR_REGIONS, activeCountryForHref, type CountryEntry } from "@/data/country-selector";

// Full-page version of sap.com's country/region selector: every selector
// country, grouped by region. Each link opens that country's local site.
function CountryLink({ country, current }: { country: CountryEntry; current: boolean }) {
  return (
    <li>
      <a className={`regions-country${current ? " is-current" : ""}`} href={country.href} aria-current={current ? "page" : undefined}>
        {/* SAP's own flag where it has one, otherwise a standard flag by country code. */}
        <img
          className="regions-flag"
          src={country.flag ?? `https://flagcdn.com/w40/${country.countryCode.toLowerCase()}.png`}
          alt=""
          width={20}
          height={20}
          loading="lazy"
        />
        <span className="regions-name">
          {country.displayTitle}
          {country.nativeTitle && country.nativeTitle !== country.displayTitle && (
            <small>{country.nativeTitle}</small>
          )}
        </span>
        {current && <span className="regions-current">Current</span>}
      </a>
    </li>
  );
}

export default function RegionsPageContent() {
  const { region, t } = useLocale();
  const [query, setQuery] = useState("");
  const current = activeCountryForHref(region?.href)?.country;
  const needle = query.trim().toLowerCase();

  const groups = useMemo(
    () =>
      SELECTOR_REGIONS.map((group) => ({
        ...group,
        countries: [...group.countries]
          .filter((c) => !needle || `${c.displayTitle} ${c.nativeTitle} ${c.countryCode}`.toLowerCase().includes(needle))
          .sort((a, b) => a.displayTitle.localeCompare(b.displayTitle)),
      })).filter((group) => group.countries.length),
    [needle]
  );
  const total = SELECTOR_REGIONS.reduce((sum, group) => sum + group.countries.length, 0);
  const shown = groups.reduce((sum, group) => sum + group.countries.length, 0);

  return (
    <div className="regions-shell">
      <p className="regions-eyebrow">SAP worldwide</p>
      <h1 className="regions-title">Choose your country or region</h1>
      <p className="regions-intro">
        Select your location to see local products, events, pricing and contacts. {total} countries and regions.
      </p>

      <div className="regions-search">
        <input
          type="search"
          placeholder="Search country or region"
          aria-label="Search country or region"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <span aria-live="polite">{needle ? (shown ? `${shown} ${t("resultsReturned")}` : t("noMatchesFound")) : ""}</span>
      </div>

      {groups.map((group) => (
        <section className="regions-group" key={group.id} aria-labelledby={`regions-${group.id}`}>
          <div className="regions-group-head">
            <h2 id={`regions-${group.id}`}>{t(group.labelKey)}</h2>
            <span>{group.countries.length}</span>
          </div>
          <ul className="regions-list">
            {group.countries.map((country) => (
              <CountryLink
                key={`${group.id}-${country.countryCode}-${country.href}`}
                country={country}
                current={!!current && current.countryCode === country.countryCode}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

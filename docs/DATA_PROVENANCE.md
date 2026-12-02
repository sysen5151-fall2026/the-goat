# NYC Catalog Provenance

`data/nyc-poi-v1.json` is the current 1010-record curated catalog; 1000 records are
published and ten paused or duplicate records remain unpublished. Each
record carries its own primary `sourceUrl` and `reviewedOn` value. The
per-place source and research links for the 1000 published records are in
`data/sources/nyc-published-1000-sources-2026-11-23.csv`. The recorded dates
span October 5–7, November 2–3, and November 23, 2026. The November 23
updates expanded the published catalog by 670 places and corrected named source links,
paused venues, duplicate records, Paley Center hours, Museum of Ice Cream
hours, and Ess-a-Bagel's Third Avenue location; it is not a fresh review of
every existing record. The first 500-place source register remains as a historical
snapshot; this second 500-place expansion added restaurants, bakeries, cafes,
bookshops, public libraries, parks, waterfronts, and cultural venues across all
five boroughs. Other source availability,
coordinates, access notes, and USD planning allowances should be revalidated
before a production release.

The 1000-place CSV is the current per-place source register; the JSON stores each place's
primary source for the app. Geoapify/OpenStreetMap
listings may join a plan at request time, but they are marked unreviewed and are
not published into this catalog. The local `verify:catalog` command checks
required fields and values without opening any source URL.

## Historical source summary

The following 200-entry register comes from an earlier catalog. It is retained
for provenance history, not as the current published-place list. For all 1000
published records, use the CSV source register and each JSON record's `sourceUrl`.

| Place | Primary source |
| --- | --- |
| Statue of Liberty National Monument | National Park Service — `nps.gov/stli` |
| Ellis Island National Museum of Immigration | National Park Service — `nps.gov/elis` |
| Brooklyn Bridge | NYC Department of Transportation — `nyc.gov` |
| One World Observatory | One World Observatory — `oneworldobservatory.com` |
| 9/11 Memorial & Museum | 9/11 Memorial & Museum — `911memorial.org` |
| New York Public Library, Stephen A. Schwarzman Building | New York Public Library — `nypl.org` |
| Grand Central Terminal | Grand Central Terminal — `grandcentralterminal.com` |
| Empire State Building | Empire State Building — `esbnyc.com` |
| Times Square | Times Square Alliance — `timessquarenyc.org` |
| Rockefeller Center | Rockefeller Center — `rockefellercenter.com` |
| The Museum of Modern Art | The Museum of Modern Art — `moma.org` |
| Central Park | Central Park Conservancy — `centralparknyc.org` |
| The Metropolitan Museum of Art | The Metropolitan Museum of Art — `metmuseum.org` |
| American Museum of Natural History | American Museum of Natural History — `amnh.org` |
| Solomon R. Guggenheim Museum | Guggenheim Museum — `guggenheim.org` |
| The High Line | Friends of the High Line — `thehighline.org` |
| Chelsea Market | Chelsea Market — `chelseamarket.com` |
| Edge at Hudson Yards | Edge — `edgenyc.com` |
| Intrepid Sea, Air & Space Museum | Intrepid Museum — `intrepidmuseum.org` |
| Brooklyn Museum | Brooklyn Museum — `brooklynmuseum.org` |
| Brooklyn Bridge Park | Brooklyn Bridge Park — `brooklynbridgepark.org` |
| Prospect Park | Prospect Park Alliance — `prospectpark.org` |
| Brooklyn Botanic Garden | Brooklyn Botanic Garden — `bbg.org` |
| The Met Cloisters | The Metropolitan Museum of Art — `metmuseum.org` |
| Whitney Museum of American Art | Whitney Museum of American Art — `whitney.org` |
| Staten Island Ferry | Staten Island Ferry — `siferry.com` |
| Governors Island | Trust for Governors Island — `govisland.com` |
| Little Island | Little Island — `littleisland.org` |
| Washington Square Park | NYC Parks — `nycgovparks.org` |
| SUMMIT One Vanderbilt | SUMMIT One Vanderbilt — `summitov.com` |
| St. Patrick's Cathedral | St. Patrick's Cathedral — `saintpatrickscathedral.org` |
| Bryant Park | Bryant Park Corporation — `bryantpark.org` |
| New York Botanical Garden | New York Botanical Garden — `nybg.org` |
| Bronx Zoo | Wildlife Conservation Society — `bronxzoo.com` |
| Tenement Museum | Tenement Museum — `tenement.org` |
| Essex Market | Essex Market — `essexmarket.nyc` |
| Katz's Delicatessen | Katz's Delicatessen — `katzsdelicatessen.com` |
| Coney Island Beach & Boardwalk | NYC Parks — `nycgovparks.org` |
| Roosevelt Island Tramway | Roosevelt Island Operating Corporation — `rioc.ny.gov` |
| The Frick Collection | The Frick Collection — `frick.org` |
| Museum of the City of New York | Museum of the City of New York — `mcny.org` |
| Cooper Hewitt, Smithsonian Design Museum | Cooper Hewitt, Smithsonian Design Museum — `cooperhewitt.org` |
| Neue Galerie New York | Neue Galerie New York — `neuegalerie.org` |
| The Morgan Library & Museum | The Morgan Library & Museum — `themorgan.org` |
| New York Historical | New York Historical — `nyhistory.org` |
| El Museo del Barrio | El Museo del Barrio — `elmuseo.org` |
| MoMA PS1 | MoMA PS1 — `momaps1.org` |
| Museum of the Moving Image | Museum of the Moving Image — `movingimage.org` |
| Queens Museum | Queens Museum — `queensmuseum.org` |
| The Noguchi Museum | The Noguchi Museum — `noguchi.org` |
| New York Transit Museum | New York Transit Museum — `nytransitmuseum.org` |
| Fraunces Tavern Museum | Fraunces Tavern Museum — `frauncestavernmuseum.org` |
| The Jewish Museum | The Jewish Museum — `thejewishmuseum.org` |
| Museum of Arts and Design | Museum of Arts and Design — `madmuseum.org` |
| Louis Armstrong House Museum | Louis Armstrong House Museum — `louisarmstronghouse.org` |
| Federal Hall National Memorial | National Park Service — `nps.gov/feha` |
| Apollo Theater | Apollo Theater — `apollotheater.org` |
| Lincoln Center | Lincoln Center — `lincolncenter.org` |
| Carnegie Hall | Carnegie Hall — `carnegiehall.org` |
| Radio City Music Hall | Radio City Music Hall — `msg.com` |
| Cathedral of St. John the Divine | Cathedral of St. John the Divine — `stjohndivine.org` |
| Trinity Church Wall Street | Trinity Church Wall Street — `trinitychurchnyc.org` |
| General Grant National Memorial | National Park Service — `nps.gov/gegr` |
| Stonewall National Monument | National Park Service — `nps.gov/ston` |
| Castle Clinton National Monument | National Park Service — `nps.gov/cacl` |
| Hamilton Grange National Memorial | National Park Service — `nps.gov/hagr` |
| Yankee Stadium | New York Yankees (MLB) — `mlb.com` |
| Flushing Meadows–Corona Park | NYC Parks — `nycgovparks.org` |
| The Battery | The Battery Conservancy — `thebattery.org` |
| Hudson River Park | Hudson River Park — `hudsonriverpark.org` |
| Riverside Park | Riverside Park Conservancy — `riversideparknyc.org` |
| Fort Tryon Park | NYC Parks — `nycgovparks.org` |
| Domino Park | Domino Park — `dominopark.com` |
| Gantry Plaza State Park | New York State Parks — `parks.ny.gov` |
| Socrates Sculpture Park | Socrates Sculpture Park — `socratessculpturepark.org` |
| Green-Wood Cemetery | Green-Wood — `green-wood.com` |
| Jacob Riis Park | National Park Service (Gateway National Recreation Area) — `nps.gov/gate` |
| Madison Square Park | Madison Square Park Conservancy — `madisonsquarepark.org` |
| Union Square | Union Square Partnership — `unionsquarenyc.org` |
| South Street Seaport | The Seaport — `theseaport.nyc` |
| Luna Park | Luna Park — `lunaparknyc.com` |
| New York Aquarium | Wildlife Conservation Society — `nyaquarium.com` |
| Wave Hill | Wave Hill — `wavehill.org` |
| Snug Harbor Cultural Center & Botanical Garden | Snug Harbor — `snug-harbor.org` |
| Smorgasburg | Smorgasburg — `smorgasburg.com` |
| Russ & Daughters | Russ & Daughters — `russanddaughters.com` |
| Peter Luger Steak House | Peter Luger Steak House — `peterluger.com` |
| Grand Central Oyster Bar | Grand Central Oyster Bar — `oysterbarny.com` |
| Joe's Pizza | Joe's Pizza — `joespizzanyc.com` |
| Lombardi's Pizza | Lombardi's — `firstpizza.com` |
| Junior's Restaurant | Junior's — `juniorscheesecake.com` |
| Sylvia's Restaurant | Sylvia's Restaurant — `sylviasrestaurant.com` |
| Di Fara Pizza | Di Fara Pizza — `difarapizzany.com` |
| Zabar's | Zabar's — `zabars.com` |
| Ferrara Bakery & Cafe | Ferrara Bakery & Cafe — `ferraranyc.com` |
| Veselka | Veselka — `veselka.com` |
| The Halal Guys | The Halal Guys — `thehalalguys.com` |
| Nathan's Famous | Nathan's Famous — `nathansfamous.com` |
| Keens Steakhouse | Keens Steakhouse — `keens.com` |
| Arthur Avenue | Arthur Avenue Bronx — `arthuravenuebronx.com` |
| Museum of Jewish Heritage | Museum of Jewish Heritage — `mjhnyc.org` |
| Museum of Chinese in America | Museum of Chinese in America — `mocanyc.org` |
| Asia Society and Museum | Asia Society — `asiasociety.org` |
| National Museum of the American Indian, New York | National Museum of the American Indian — `americanindian.si.edu` |
| Theodore Roosevelt Birthplace National Historic Site | Theodore Roosevelt Birthplace National Historic Site — `nps.gov` |
| Merchant's House Museum | Merchant's House Museum — `merchantshouse.org` |
| Morris-Jumel Mansion | Morris-Jumel Mansion — `morrisjumel.org` |
| Dyckman Farmhouse Museum | Dyckman Farmhouse Museum — `dyckmanfarmhouse.org` |
| Bronx Museum of the Arts | Bronx Museum of the Arts — `bronxmuseum.org` |
| The Studio Museum in Harlem | The Studio Museum in Harlem — `studiomuseum.org` |
| Staten Island Museum | Staten Island Museum — `statenislandmuseum.org` |
| Historic Richmond Town | Historic Richmond Town — `historicrichmondtown.org` |
| Alice Austen House | Alice Austen House — `aliceausten.org` |
| New York Hall of Science | New York Hall of Science — `nysci.org` |
| Edgar Allan Poe Cottage | Edgar Allan Poe Cottage — `poecottage.org` |
| Van Cortlandt House Museum | Van Cortlandt House Museum — `vchm.org` |
| International Center of Photography | International Center of Photography — `icp.org` |
| American Folk Art Museum | American Folk Art Museum — `folkartmuseum.org` |
| SculptureCenter | SculptureCenter — `sculpture-center.org` |
| Weeksville Heritage Center | Weeksville Heritage Center — `weeksvillesociety.org` |
| Bowne House | Bowne House — `bownehouse.org` |
| Bartow-Pell Mansion Museum | Bartow-Pell Mansion Museum — `bartowpellmansionmuseum.org` |
| New Museum | New Museum — `newmuseum.org` |
| Flatiron Building | Flatiron NoMad Partnership — `flatironnomad.nyc` |
| Chrysler Building | NYC Landmarks Preservation Commission — `s-media.nyc.gov` |
| New York Stock Exchange | New York Stock Exchange — `nyse.com` |
| Charging Bull | Charging Bull — `chargingbull.com` |
| Woolworth Building | Woolworth Building Lobby Tours — `woolworthtours.com` |
| The Oculus, World Trade Center | Westfield World Trade Center — `westfield.com` |
| St. Paul's Chapel | Trinity Church Wall Street — `trinitychurchnyc.org` |
| New York City Hall | NYC Public Design Commission — `nyc.gov` |
| United Nations Headquarters | United Nations Visitor Centre — `visit.un.org` |
| Columbus Circle | Columbus Circle — `nycgovparks.org` |
| The Riverside Church | The Riverside Church — `trcnyc.org` |
| Columbia University | Columbia University — `columbia.edu` |
| Temple Emanu-El | Temple Emanu-El — `emanuelnyc.org` |
| The Plaza Hotel | The Plaza Hotel — `theplazany.com` |
| Manhattan Bridge | NYC Department of Transportation — `nyc.gov` |
| Williamsburg Bridge | NYC Department of Transportation — `nyc.gov` |
| Little Red Lighthouse | NYC Parks — `nycgovparks.org` |
| Grand Army Plaza | Grand Army Plaza — `nycgovparks.org` |
| Brooklyn Heights Promenade | Brooklyn Heights Promenade — `nycgovparks.org` |
| Deno's Wonder Wheel | Deno's Wonder Wheel — `denoswonderwheel.com` |
| Hotel Chelsea | Hotel Chelsea — `hotelchelsea.com` |
| Jefferson Market Library | New York Public Library — `nypl.org` |
| Brooklyn Navy Yard | Brooklyn Navy Yard — `brooklynnavyyard.org` |
| Industry City | Industry City — `industrycity.com` |
| Gracie Mansion | Gracie Mansion — `nyc.gov` |
| Vessel | Hudson Yards — `hudsonyardsnewyork.com` |
| High Bridge | NYC Parks — `nycgovparks.org` |
| Madison Square Garden | Madison Square Garden — `msg.com` |
| Citi Field | Citi Field — `mlb.com` |
| Brooklyn Academy of Music | Brooklyn Academy of Music — `bam.org` |
| Kings Theatre | Kings Theatre — `us.atgtickets.com` |
| Village Vanguard | Village Vanguard — `villagevanguard.com` |
| Strand Bookstore | Strand Bookstore — `strandbooks.com` |
| Macy's Herald Square | Macy's Herald Square — `l.macys.com` |
| Pelham Bay Park | Pelham Bay Park — `nycgovparks.org` |
| City Island | NYC Tourism + Conventions — `nyctourism.com` |
| Van Cortlandt Park | Van Cortlandt Park — `nycgovparks.org` |
| Inwood Hill Park | Inwood Hill Park — `nycgovparks.org` |
| Carl Schurz Park | Carl Schurz Park — `carlschurzparknyc.org` |
| Tompkins Square Park | Tompkins Square Park — `nycgovparks.org` |
| Fort Greene Park | NYC Parks — `nycgovparks.org` |
| Floyd Bennett Field | Floyd Bennett Field — `nps.gov` |
| Jamaica Bay Wildlife Refuge | Jamaica Bay Wildlife Refuge — `nps.gov` |
| Rockaway Beach | NYC Parks — `nycgovparks.org` |
| Brighton Beach | NYC Tourism + Conventions — `nyctourism.com` |
| Astoria Park | NYC Parks — `nycgovparks.org` |
| Queens Botanical Garden | Queens Botanical Garden — `queensbotanical.org` |
| Staten Island Greenbelt | Staten Island Greenbelt — `sigreenbelt.org` |
| Fort Wadsworth | Fort Wadsworth — `nps.gov` |
| Conference House | Conference House — `conferencehouse.org` |
| Randall's Island Park | Randall's Island Park Alliance — `randallsisland.org` |
| Shirley Chisholm State Park | New York State Parks — `parks.ny.gov` |
| Fort Totten Park | NYC Parks — `nycgovparks.org` |
| FDR Boardwalk and Beach | NYC Parks — `nycgovparks.org` |
| Barney Greengrass | Barney Greengrass — `barneygreengrass.com` |
| Sardi's | Sardi's — `sardis.com` |
| Balthazar | Balthazar — `balthazarny.com` |
| Tavern on the Green | Tavern on the Green — `tavernonthegreen.com` |
| The River Café | The River Café — `rivercafe.com` |
| Yonah Schimmel Knish Bakery | Yonah Schimmel Knish Bakery — `knishery.com` |
| Economy Candy | Economy Candy — `economycandy.com` |
| Magnolia Bakery | Magnolia Bakery — `magnoliabakery.com` |
| Nom Wah Tea Parlor | Nom Wah Tea Parlor — `nomwah.com` |
| Joe's Shanghai | Joe's Shanghai — `joeshanghairestaurants.com` |
| Totonno's Pizzeria Napolitano | Totonno's Pizzeria Napolitano — `totonnosconeyisland.com` |
| John's of Bleecker Street | John's of Bleecker Street — `johnsofbleecker.com` |
| L&B Spumoni Gardens | L&B Spumoni Gardens — `spumonigardens.com` |
| Minetta Tavern | Minetta Tavern — `minettatavernny.com` |
| McSorley's Old Ale House | McSorley's Old Ale House — `mcsorleysoldalehouse.nyc` |
| White Horse Tavern | White Horse Tavern — `whitehorsetavern1880.com` |
| Grimaldi's Pizzeria | Grimaldi's Pizzeria — `grimaldispizzeria.com` |
| Manhattan Chinatown | Manhattan Chinatown — `explorechinatown.com` |
| Flushing Chinatown | NYC Tourism + Conventions — `nyctourism.com` |
| Serendipity 3 | Serendipity 3 — `serendipity3.com` |
| Pete's Tavern | Pete's Tavern — `petestavern.com` |
| Jackson Heights | NYC Tourism + Conventions — `nyctourism.com` |
| The Paley Center for Media | The Paley Center for Media — `paleycenter.org` |

## Data rules

- `published: true` is required before a record can be selected.
- `planningAllowanceUsd` is an internal planning allowance, not a quoted ticket
  price, fare, or food bill.
- `sourceUrl` is presented to the visitor so that current conditions can be
  checked outside the product.
- A future release must add a dated review record before changing an existing
  place's source, coordinates, tags, access note, or allowance.

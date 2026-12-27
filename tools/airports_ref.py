"""Hand-kept reference values used by build_data.py."""

# Yearly passengers in millions (rounded public figures) where Eurostat has no full total: the UK,
# airports outside the EU, and hubs whose long-haul traffic is missing from the pair tables.
PAX_M = {
    "LHR": 84, "LGW": 43, "MAN": 31, "STN": 30, "LTN": 17, "EDI": 16, "BHX": 13, "BRS": 10.6, "GLA": 8, "BFS": 6.8,
    "LPL": 5, "NCL": 5, "LBA": 4.2, "EMA": 4, "LCY": 3.6, "ABZ": 2.3, "BHD": 2.4, "SOU": 0.9, "CWL": 0.9, "INV": 0.8,
    "BOH": 1, "EXT": 0.4, "NWI": 0.4, "TEE": 0.2, "LDY": 0.2, "JER": 1.5, "GCI": 0.7, "IOM": 0.6,
    "CDG": 70, "AMS": 67, "MAD": 66, "FRA": 62, "BCN": 55, "MUC": 42, "ORY": 33, "LIS": 35, "ZRH": 31, "VIE": 32,
    "IST": 80, "SAW": 41, "DXB": 92, "DOH": 52, "JFK": 63, "EWR": 49, "BOS": 43, "ORD": 80, "IAD": 27, "YYZ": 46, "YUL": 22,
    "FCO": 49, "MXP": 29, "LIN": 10, "CPH": 30, "OSL": 26, "ARN": 23, "DUB": 34, "ATH": 32, "WAW": 21, "PRG": 16, "BUD": 17,
    "HEL": 16, "AYT": 38, "TLV": 18, "CMN": 13, "RAK": 9, "CAI": 29, "SIN": 67, "BKK": 62, "HND": 85, "GRU": 43,
}

CITY_NAMES = {("BE", "Brussels"): "Brussel", ("BE", "Antwerp"): "Antwerpen", ("BE", "Ghent"): "Gent", ("DE", "Munich"): "München", ("DE", "Nuremberg"): "Nürnberg",
              ("AT", "Vienna"): "Wien", ("PT", "Lisbon"): "Lisboa", ("CH", "Geneva"): "Genève", ("NL", "The Hague"): "Den Haag",
              ("ES", "Gasteiz / Vitoria"): "Vitoria-Gasteiz", ("CH", "Sankt Gallen"): "St. Gallen", ("BE", "Schaerbeek"): "Schaarbeek", ("BE", "Ixelles"): "Elsene", ("BE", "Uccle"): "Ukkel", ("BE", "Molenbeek-Saint-Jean"): "Molenbeek"}

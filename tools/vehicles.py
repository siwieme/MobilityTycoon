"""Vehicle catalogue: real types with approximate public figures.

price in EUR new (old types: second-hand), maint = EUR/day, km = EUR per km (energy + wear),
cap = seats (trains, coaches, planes) or seats + standing room (buses, trams).
q = Wikimedia Commons search for the photo, mlg = MLGTraffic side-view drawings.
"""

S = "SNCB/AED/SNCB_"
V = "SNCB/V/SNCB_"


def train(id, name, op, cc, year, price, cap, vmax, volts, comfort, rel, maint, km, q, mlg=(), power="electric", gauge=1435, cars=3, body="#d8dee8", accent="#3b82f6"):
    return dict(id=id, kind="train", name=name, op=op, cc=cc, year=year, price=price, cap=cap, vmax=vmax, volts=volts, comfort=comfort, rel=rel,
                maint=maint, km=km, q=q, mlg=list(mlg), power=power, gauge=gauge, cars=cars, body=body, accent=accent)


TRAINS = [
    # Belgium
    train("am62", "MR 62–79 (Classic)", "NMBS/SNCB", "BE", 1962, 650_000, 178, 140, [3], 1, .86, 380, 2.4, "SNCB AM 62 klassiek motorstel", [S + "AM66_M2_B", S + "AM66_M1_B"], cars=2),
    train("am80", "MR 80 Break", "NMBS/SNCB", "BE", 1981, 1_600_000, 270, 160, [3], 2, .90, 520, 3.0, "SNCB AM80 Break train station", [S + "AM80_ABDx_Mem3", S + "AM80_B_Mem3", S + "AM80_Bx_Mem3"]),
    train("am96", "MR 96", "NMBS/SNCB", "BE", 1996, 3_400_000, 250, 160, [3, 25], 3, .92, 560, 3.1, "SNCB AM 96", [S + "AM96_AX", S + "AM96_BBic", S + "AM96_BX"]),
    train("am08", "MR 08 Desiro ML", "NMBS/SNCB", "BE", 2011, 6_200_000, 280, 160, [3, 25], 3, .95, 480, 2.6, "SNCB AM08 Desiro ML", [S + "AM08_a", S + "AM08_0_b", S + "AM08_0_c"]),
    train("mw41", "MW 41", "NMBS/SNCB", "BE", 2000, 1_900_000, 150, 120, [], 2, .91, 420, 3.2, "SNCB MW41 autorail gare", [S + "MW41_AB", S + "MW41_B"], power="diesel", cars=2),
    train("m6set", "HLE 18 + 6× M6", "NMBS/SNCB", "BE", 2011, 15_500_000, 780, 160, [3, 25], 3, .93, 1500, 6.6, "SNCB voiture M6 train", ["SNCB/LE/SNCB_HLE18II", V + "M6_RG_A", V + "M6_RG_B", V + "M6_RG_B", V + "M6_RG_B", V + "M6_RG_B", V + "M6_RG_Bx"], cars=7),
    train("m7set", "HLE 18 + 6× M7", "NMBS/SNCB", "BE", 2019, 21_500_000, 840, 200, [3, 25], 4, .95, 1500, 6.8, "NMBS M7", ["SNCB/LE/SNCB_HLE18II", V + "M7_AB", V + "M7_B", V + "M7_B", V + "M7_B", V + "M7_B", V + "M7_BDx"], cars=7),
    train("i11set", "HLE 18 + 8× I11", "NMBS/SNCB", "BE", 1997, 11_000_000, 640, 200, [3, 25], 4, .92, 1350, 6.2, "SNCB I11", ["SNCB/LE/SNCB_HLE18II", V + "I11_A", V + "I11_B", V + "I11_B", V + "I11_B", V + "I11_B", V + "I11_BDx"], cars=8),
    # Netherlands
    train("ns_icm", "ICM Koploper", "NS", "NL", 1983, 2_300_000, 230, 160, [1.5], 3, .89, 460, 3.0, "NS ICM Koploper", ["NS/A/NS_ICM1_mBDk", "NS/A/NS_ICM1_AB", "NS/A/NS_ICM1_sBk"]),
    train("ns_virm", "VIRM (6 cars)", "NS", "NL", 1994, 12_500_000, 570, 160, [1.5], 3, .93, 950, 5.4, "NS VIRM", ["NS/A/NS_VIRM_mBvk_RG", "NS/A/NS_VIRM_ABv3_RG", "NS/A/NS_VIRM_ABv5_RG", "NS/A/NS_VIRM_ABv6_RG", "NS/A/NS_VIRM_mBv7_RG", "NS/A/NS_VIRM_mBvk_RG"], cars=6),
    train("ns_sng", "Sprinter SNG", "NS", "NL", 2018, 5_800_000, 200, 160, [1.5], 3, .96, 440, 2.5, "NS SNG Sprinter Nieuwe Generatie", ["NS/A/NS_Civity_a", "NS/A/NS_Civity_b", "NS/A/NS_Civity_c"], cars=4),
    train("ns_icng", "ICNG", "NS", "NL", 2023, 13_500_000, 420, 200, [1.5, 3, 25], 4, .92, 700, 4.0, "NS ICNG", ["NS/A/NS_ICNG_3100_a", "NS/A/NS_ICNG_3100_c", "NS/A/NS_ICNG_3100_d", "NS/A/NS_ICNG_3100_e", "NS/A/NS_ICNG_3100_a"], cars=5),
    # Luxembourg
    train("cfl_2200", "Série 2200", "CFL", "LU", 2004, 6_800_000, 330, 160, [25], 3, .93, 500, 3.0, "CFL 2200", ["CFL/AED/CFL_2200_Z1_L1", "CFL/AED/CFL_2200_Z3_L1", "CFL/AED/CFL_2200_Z5_L1"]),
    train("cfl_kiss", "KISS série 2300", "CFL", "LU", 2014, 9_800_000, 300, 160, [15, 25], 4, .95, 560, 3.2, "CFL 2300 KISS", ["CFL/AED/CFL_2300a_L1", "CFL/AED/CFL_2300c_L1"]),
    # Germany
    train("db_425", "BR 425", "DB", "DE", 1999, 2_900_000, 206, 160, [15], 2, .90, 440, 2.7, "DB Baureihe 425", cars=4, body="#e2001a", accent="#fff"),
    train("lint41", "Coradia LINT 41", "DB", "DE", 2000, 3_000_000, 120, 140, [], 2, .93, 380, 2.9, "Alstom Coradia LINT 41 DB 648", ["DB/AD/DB_648_2_VRR2"], power="diesel", cars=2),
    train("db_445", "Twindexx Vario BR 445", "DB", "DE", 2012, 10_800_000, 450, 160, [15], 3, .92, 650, 3.7, "DB Baureihe 445 Twindexx Vario", ["DB/AE/DB_445_a_NahSH", "DB/AE/DB_445_b_NahSH"], cars=4),
    train("db_ic2", "Intercity 2", "DB", "DE", 2015, 14_500_000, 470, 160, [15], 3, .91, 850, 4.4, "DB Intercity 2 Twindexx", ["DB/LE/DB_146_5_ICE", "DB/V/DB_DBpza682_2_ICE", "DB/V/DB_DBpza682_2_ICE", "DB/V/DB_DBpza682_2_ICE", "DB/V/DB_DApza687_2_ICE", "DB/V/DB_DBpbzfa668_2_ICE"], cars=6),
    train("db_icet", "ICE T (BR 411)", "DB", "DE", 1999, 15_500_000, 372, 230, [15], 4, .90, 1000, 4.9, "ICE T Baureihe 411", ["DB/ICE/DB_411_0_2S_ICE2", "DB/ICE/DB_411_1_2S_ICE2", "DB/ICE/DB_411_2_2S_ICE2", "DB/ICE/DB_411_7_2S_ICE2", "DB/ICE/DB_411_6_2S_ICE2", "DB/ICE/DB_411_5_2S_ICE2"], cars=7),
    train("db_ice3m", "ICE 3M (BR 406)", "DB", "DE", 2000, 25_000_000, 430, 300, [1.5, 3, 15, 25], 5, .88, 1300, 6.0, "ICE 3M Baureihe 406", ["DB/ICE/DB_406_%d_ICE2" % i for i in (0, 1, 2, 3, 8, 7, 6, 5)], cars=8),
    train("db_ice4", "ICE 4 (12 cars)", "DB", "DE", 2017, 36_000_000, 830, 250, [15], 4, .94, 1700, 8.2, "ICE 4 Baureihe 412", cars=12, body="#f4f4f4", accent="#e2001a"),
    # France
    train("sncf_x73500", "X 73500", "SNCF", "FR", 1999, 1_500_000, 80, 140, [], 2, .91, 330, 2.2, "SNCF X 73500 TER", power="diesel", cars=1, body="#e8ecf2", accent="#1c3f94"),
    train("sncf_2nng", "TER 2N NG", "SNCF", "FR", 2004, 6_600_000, 330, 160, [1.5, 25], 3, .92, 500, 3.0, "SNCF Z 24500", ["SNCF/AE/Z24500_T2BLor_Z1", "SNCF/AE/Z24500_T2BLor_Z3", "SNCF/AE/Z24500_T2BLor_Z5"]),
    train("sncf_regiolis", "Régiolis bi-mode", "SNCF", "FR", 2014, 7_800_000, 220, 160, [1.5, 25], 3, .92, 560, 3.5, "SNCF Régiolis B 84500", power="bimode", cars=4, body="#e8ecf2", accent="#1c3f94"),
    train("sncf_regio2n", "Régio 2N", "SNCF", "FR", 2014, 11_000_000, 505, 200, [1.5, 25], 3, .93, 720, 4.2, "SNCF Regio 2N Z 55500", ["SNCF/AE/Regio2N_" + x for x in ("VE1N1_ARA", "VI2NL_ARA", "VI1N1_ARA", "VI2NC_ARA", "VI1N2_ARA", "VE2N_ARA")], cars=6),
    train("sncf_ouigo", "Ouigo (TGV Duplex)", "SNCF", "FR", 2013, 18_500_000, 634, 320, [1.5, 25], 2, .93, 1300, 6.4, "Ouigo TGV Duplex", ["SNCF/TGV/TGVOuigo_" + x for x in ("M", "R1", "R2", "R4", "R5", "R8", "M")], cars=10),
    train("sncf_2n2", "TGV inOui Euroduplex", "SNCF", "FR", 2011, 26_000_000, 556, 320, [1.5, 3, 15, 25], 4, .94, 1500, 7.0, "TGV Euroduplex inOui", ["SNCF/TGV/TGVDup_InOui_" + x for x in ("M", "R1", "R2", "R3", "R4", "R5", "R6", "R8", "M")], cars=10),
    # Eurostar
    train("eu_pbka", "Eurostar PBKA", "Eurostar", "BE", 1996, 21_000_000, 377, 300, [1.5, 3, 15, 25], 5, .90, 1450, 6.6, "Eurostar PBKA ex-Thalys", ["Intl/Eurostar_PBKA_M"] + ["Intl/Eurostar_PBA_R%d" % i for i in (1, 2, 3, 4, 5, 6, 8)] + ["Intl/Eurostar_PBKA_M"], cars=10),
    train("eu_e320", "Eurostar e320", "Eurostar", "GB", 2015, 37_000_000, 894, 320, [1.5, 3, 25], 5, .94, 2100, 9.5, "Eurostar e320", ["Intl/Eurostar_e320_" + x for x in ("EC01_ES3", "TC02_ES3", "CC03_ES3", "MC04_ES3", "CC06_ES3", "TC07_ES3", "CC08_ES3", "EC01_ES3")], cars=16),
    # Austria
    train("obb_talent", "Talent 4023", "ÖBB", "AT", 2004, 2_700_000, 151, 140, [15, 25], 2, .92, 400, 2.4, "ÖBB 4023 Talent", ["OBB/AE/OBB_4023a_CityJet", "OBB/AE/OBB_4023c_CityJet", "OBB/AE/OBB_4023b_CityJet"]),
    train("obb_cityjet", "Cityjet Desiro ML", "ÖBB", "AT", 2016, 6_400_000, 244, 160, [15, 25], 3, .96, 470, 2.6, "ÖBB 4746 Cityjet", ["OBB/AE/OBB_4746_0_Cityjet", "OBB/AE/OBB_4746_5_Cityjet", "OBB/AE/OBB_4746_0_Cityjet"]),
    train("obb_railjet", "Railjet", "ÖBB", "AT", 2008, 23_000_000, 442, 230, [15, 25], 5, .95, 1400, 6.4, "ÖBB Railjet", ["OBB/LE/OBB_1116_Railjet", "OBB/V/OBB_Railjet_Bmpvz_RJ", "OBB/V/OBB_Railjet_Bmpz_RJ", "OBB/V/OBB_Railjet_Bmpz_RJ", "OBB/V/OBB_Railjet_ARbmpz_RJ", "OBB/V/OBB_Railjet_Ampz_RJ", "OBB/V/OBB_Railjet_1S_Afmpz_RJ"], cars=8),
    # Switzerland
    train("sbb_flirt", "FLIRT RABe 523", "SBB", "CH", 2004, 5_200_000, 181, 160, [15], 3, .96, 430, 2.4, "SBB RABe 523 FLIRT", ["Suisse/CFF/AE/CFF_RABe523_%s_RegR" % x for x in "abcd"], cars=4),
    train("sbb_kiss", "KISS RABe 511", "SBB", "CH", 2011, 13_800_000, 535, 160, [15], 3, .96, 760, 4.6, "SBB RABe 511 KISS", ["Suisse/CFF/AE/CFF_RABe511_%s_Regio" % x for x in "aedcb"], cars=6),
    train("sbb_astoro", "Astoro RABe 503", "SBB", "CH", 2009, 21_000_000, 430, 250, [3, 15], 5, .92, 1250, 5.8, "SBB RABe 503 Astoro", ["Suisse/CFF/AE/CFF_RABe503_" + x for x in ("Bpmt", "Bm", "B", "WRA", "A", "Apmt")], cars=7),
    # Spain and Portugal
    train("re_civia", "Civia 465", "Renfe", "ES", 2003, 4_600_000, 277, 120, [3], 2, .93, 460, 2.9, "Renfe Civia 465 Cercanías", gauge=1668, cars=5, body="#f4f4f4", accent="#d4007a"),
    train("re_449", "Serie 449 Media Distancia", "Renfe", "ES", 2009, 6_700_000, 263, 160, [3], 3, .93, 520, 3.1, "Renfe 449 Media Distancia", gauge=1668, cars=5, body="#f4f4f4", accent="#e35205"),
    train("re_598", "Serie 598", "Renfe", "ES", 2004, 3_400_000, 188, 160, [], 3, .91, 520, 3.7, "Renfe serie 598 automotor", power="diesel", gauge=1668, cars=3, body="#f4f4f4", accent="#e35205"),
    train("re_120", "Alvia S-120 (gauge-changing)", "Renfe", "ES", 2005, 17_500_000, 237, 250, [3, 25], 4, .90, 1100, 5.0, "Renfe Alvia 120", gauge=0, cars=4, body="#f4f4f4", accent="#7a1f5c"),
    train("re_103", "AVE S-103 (Velaro E)", "Renfe", "ES", 2007, 29_500_000, 404, 310, [25], 5, .96, 1350, 6.2, "AVE S-103 Renfe", cars=8, body="#f4f4f4", accent="#7a1f5c"),
    train("cp_2240", "UTE 2240", "CP", "PT", 2003, 1_900_000, 264, 120, [25], 2, .90, 430, 2.8, "CP UTE 2240", gauge=1668, cars=3, body="#f3d21b", accent="#0b7a3b"),
    train("cp_4000", "Alfa Pendular", "CP", "PT", 1999, 10_500_000, 299, 220, [25], 4, .91, 980, 4.8, "CP Alfa Pendular 4000", gauge=1668, cars=6, body="#e8ecf2", accent="#0b7a3b"),
    # United Kingdom
    train("uk_156", "Class 156 Super Sprinter", "Northern", "GB", 1987, 900_000, 146, 120, [], 1, .89, 380, 2.8, "Class 156 Northern Rail station", power="diesel", cars=2, body="#e8ecf2", accent="#262262"),
    train("uk_377", "Class 377 Electrostar", "Southern", "GB", 2001, 5_400_000, 241, 160, [.75, 25], 3, .94, 480, 2.8, "Southern Class 377 Electrostar", cars=4, body="#e8f0e0", accent="#0a5b3a"),
    train("uk_800", "Class 802 IET", "GWR", "GB", 2017, 15_800_000, 326, 200, [25], 4, .93, 900, 4.6, "GWR Class 802", power="bimode", cars=5, body="#0a493e", accent="#fff"),
]


def road(kind, id, name, maker, year, price, cap, vmax, comfort, rel, maint, km, q, power="diesel", mlg=(), length=12):
    return dict(id=id, kind=kind, name=name, op=maker, cc="", year=year, price=price, cap=cap, vmax=vmax, comfort=comfort, rel=rel,
                maint=maint, km=km, q=q, mlg=list(mlg), power=power, length=length, volts=[], gauge=0)


TRAMS = [
    road("tram", "pcc7000", "PCC 7000", "La Brugeoise", 1952, 180_000, 110, 60, 1, .85, 90, 1.7, "Brussels tram PCC 7000", "electric", ["Urbains/B/Bruxelles_7000_L3"], 14),
    road("tram", "pcc7700", "PCC 7700 articulated", "BN", 1971, 380_000, 165, 60, 1, .87, 120, 2.1, "Brussels tram 7700", "electric", ["Urbains/B/Bruxelles_7700_L3"], 21),
    road("tram", "tatra_kt4", "Tatra KT4", "ČKD", 1976, 420_000, 150, 65, 1, .88, 120, 2.0, "Tatra KT4 tram Berlin", "electric", (), 19),
    road("tram", "hermelijn", "Hermelijn", "Siemens/BN", 1999, 1_300_000, 180, 70, 2, .92, 150, 2.3, "Hermelijn tram Gent De Lijn", "electric", (), 30),
    road("tram", "tfs2", "TFS Grenoble", "Alstom", 1987, 800_000, 176, 70, 2, .90, 140, 2.2, "tramway Grenoble TFS", "electric", ["Urbains/TAG_TFS2_RG"], 29),
    road("tram", "combino", "Combino", "Siemens", 1996, 1_500_000, 178, 70, 3, .91, 160, 2.3, "Siemens Combino Amsterdam tram", "electric", (), 30),
    road("tram", "citadis302", "Citadis 302", "Alstom", 2000, 2_100_000, 200, 70, 3, .94, 170, 2.4, "Alstom Citadis 302 Lyon", "electric", ["Urbains/Lyon_Citadis302_T1"], 33),
    road("tram", "citadis402", "Citadis 402", "Alstom", 2001, 2_700_000, 285, 70, 3, .94, 210, 2.9, "Citadis 402 Bordeaux tram", "electric", ["Urbains/Bordeaux_Citadis402"], 44),
    road("tram", "ulf", "ULF", "Siemens/SGP", 1995, 1_500_000, 207, 70, 3, .90, 200, 2.6, "Wien ULF Straßenbahn", "electric", (), 35),
    road("tram", "variobahn", "Variobahn", "Stadler", 1996, 1_700_000, 221, 70, 3, .92, 180, 2.4, "Stadler Variobahn München", "electric", (), 34),
    road("tram", "flexity_be", "Flexity Berlin", "Bombardier", 2008, 2_900_000, 245, 70, 4, .95, 190, 2.6, "Berlin tram Flexity F8E", "electric", (), 40),
    road("tram", "flexity2", "Flexity 2", "Bombardier", 2011, 2_700_000, 260, 70, 4, .95, 190, 2.7, "Flexity 2 tram Gent", "electric", (), 43),
    road("tram", "basel_flexity", "Flexity 2 Basel", "Bombardier", 2014, 2_800_000, 256, 70, 4, .96, 190, 2.7, "Basel Flexity 2 BVB", "electric", ["Urbains/CH/Basel_Flexity2_7V"], 43),
    road("tram", "t3000", "Flexity T3000", "Bombardier", 2005, 2_200_000, 184, 70, 3, .93, 160, 2.3, "Brussels tram 3000", "electric", (), 32),
    road("tram", "avenio", "Avenio", "Siemens", 2015, 2_600_000, 238, 80, 4, .95, 180, 2.5, "HTM Avenio tram Den Haag", "electric", ["Urbains/DenHaag_Avenio_Rnet"], 35),
    road("tram", "urbos3", "Urbos 3", "CAF", 2011, 2_300_000, 218, 70, 3, .93, 170, 2.4, "tranvía de Zaragoza Urbos", "electric", (), 33),
    road("tram", "tramlink", "Tramlink", "Stadler", 2016, 2_600_000, 245, 80, 4, .95, 180, 2.5, "Stadler Tramlink", "electric", (), 42),
    road("tram", "cr4000", "CR4000 Croydon", "Bombardier", 1998, 1_500_000, 208, 80, 2, .91, 160, 2.4, "Croydon Tramlink CR4000", "electric", (), 30),
    road("tram", "m5000", "M5000 Manchester", "Bombardier", 2009, 2_300_000, 206, 80, 3, .94, 170, 2.4, "Manchester Metrolink M5000", "electric", (), 28),
    road("tram", "tng", "TNG", "Alstom", 2020, 3_300_000, 264, 70, 4, .94, 200, 2.8, "Tram Bruxelles TNG Alstom Citadis X05", "electric", (), 43),
]

BUSES = [
    road("bus", "vh_a500", "Van Hool A500", "Van Hool", 1985, 25_000, 85, 75, 1, .82, 45, 1.05, "Van Hool A500 bus"),
    road("bus", "vh_newa330", "Van Hool newA330", "Van Hool", 2001, 60_000, 90, 80, 2, .88, 40, .98, "Van Hool newA330"),
    road("bus", "citaro", "Citaro", "Mercedes-Benz", 2011, 245_000, 100, 80, 3, .95, 32, .82, "Mercedes-Benz Citaro C2"),
    road("bus", "citaro_g", "Citaro G articulated", "Mercedes-Benz", 2012, 335_000, 155, 80, 3, .94, 42, 1.08, "Mercedes-Benz Citaro G C2", length=18),
    road("bus", "lions_city", "Lion's City 12", "MAN", 2018, 250_000, 98, 80, 3, .95, 32, .80, "MAN Lion's City 12"),
    road("bus", "lions_city_g", "Lion's City 18", "MAN", 2018, 345_000, 158, 80, 3, .94, 42, 1.06, "MAN Lion's City 18", length=18),
    road("bus", "urbino12h", "Urbino 12 Hybrid", "Solaris", 2014, 330_000, 95, 80, 3, .93, 34, .66, "Solaris Urbino 12 hybrid", "hybrid"),
    road("bus", "volvo7900", "7900 Hybrid", "Volvo", 2011, 320_000, 95, 80, 3, .94, 34, .66, "Volvo 7900 Hybrid", "hybrid"),
    road("bus", "crossway", "Crossway", "Iveco", 2007, 175_000, 86, 100, 2, .94, 30, .78, "Iveco Crossway"),
    road("bus", "urbino12e", "Urbino 12 electric", "Solaris", 2019, 480_000, 85, 80, 4, .93, 24, .38, "Solaris Urbino 12 electric", "electric"),
    road("bus", "ecitaro", "eCitaro", "Mercedes-Benz", 2018, 520_000, 88, 80, 4, .93, 24, .38, "eCitaro Solobus", "electric"),
    road("bus", "ecitaro_g", "eCitaro G", "Mercedes-Benz", 2020, 690_000, 146, 80, 4, .93, 32, .52, "Mercedes-Benz eCitaro G", "electric", length=18),
    road("bus", "vdl_slfa", "Citea SLFA Electric", "VDL", 2016, 640_000, 140, 80, 4, .92, 32, .52, "VDL Citea SLFA Electric", "electric", length=18),
    road("bus", "byd_k9", "K9 / eBus-12", "BYD", 2015, 390_000, 80, 70, 3, .91, 24, .40, "BYD K9 bus Schiphol", "electric"),
    road("bus", "enviro400", "Enviro400 MMC", "Alexander Dennis", 2014, 290_000, 99, 80, 3, .93, 36, .92, "Alexander Dennis Enviro400 MMC", length=11),
    road("bus", "routemaster", "New Routemaster", "Wrightbus", 2012, 400_000, 87, 80, 4, .92, 38, .74, "New Routemaster London bus", "hybrid", length=11),
    road("bus", "exquicity", "ExquiCity 24", "Van Hool", 2012, 980_000, 180, 80, 4, .92, 60, 1.0, "Van Hool ExquiCity 24", "hybrid", length=24),
    road("bus", "swisstrolley", "Swisstrolley", "Hess", 2005, 720_000, 150, 65, 4, .94, 36, .55, "Hess Swisstrolley", "electric", length=18),
    road("coach", "setra415", "S 415 GT-HD", "Setra", 2005, 110_000, 49, 100, 3, .92, 38, .80, "Setra S 415 GT-HD"),
    road("coach", "tourismo", "Tourismo", "Mercedes-Benz", 2017, 270_000, 51, 100, 4, .96, 32, .72, "Mercedes-Benz Tourismo 2017 coach"),
    road("coach", "tourliner", "Tourliner", "Neoplan", 2016, 285_000, 50, 100, 4, .96, 32, .73, "Neoplan Tourliner"),
    road("coach", "irizar_i8", "i8", "Irizar", 2015, 340_000, 55, 100, 5, .95, 36, .78, "Irizar i8 coach"),
    road("coach", "vh_tx", "TX27 Astronef", "Van Hool", 2013, 400_000, 72, 100, 4, .94, 42, .88, "Van Hool TX Astronef coach", length=14),
    road("coach", "setra531", "S 531 DT", "Setra", 2018, 490_000, 83, 100, 4, .96, 46, .92, "Setra S 531 DT", length=14),
    road("coach", "skyliner", "Skyliner", "Neoplan", 2010, 440_000, 80, 100, 4, .95, 46, .92, "Neoplan Skyliner Flixbus", length=14),
]


def plane(id, name, maker, year, price, cap, cruise, rng, runway, comfort, rel, maint, km, q, prop=False, wide=False):
    return dict(id=id, kind="plane", name=name, op=maker, cc="", year=year, price=price, cap=cap, vmax=cruise, range=rng, runway=runway, comfort=comfort,
                rel=rel, maint=maint, km=km, q=q, mlg=[], power="prop" if prop else "jet", wide=wide, volts=[], gauge=0)


PLANES = [
    plane("saab340", "340B", "Saab", 1989, 1_900_000, 34, 520, 1700, 1200, 1, .90, 1100, 1.7, "Saab 340B aircraft", True),
    plane("atr42", "ATR 42-500", "ATR", 1995, 6_500_000, 48, 550, 1550, 1200, 2, .94, 1500, 2.1, "ATR 42-500", True),
    plane("atr72", "ATR 72-600", "ATR", 2010, 14_300_000, 70, 510, 1500, 1300, 2, .97, 1900, 2.5, "ATR 72-600", True),
    plane("q400", "Dash 8-400", "De Havilland", 2000, 10_500_000, 78, 667, 2000, 1400, 2, .95, 2300, 3.1, "Bombardier Dash 8 Q400", True),
    plane("rj85", "Avro RJ85", "BAe", 1993, 3_200_000, 95, 760, 2600, 1500, 3, .90, 3400, 6.0, "Avro RJ85"),
    plane("crj900", "CRJ900", "Bombardier", 2003, 12_500_000, 90, 830, 2900, 1800, 2, .95, 2800, 3.9, "Bombardier CRJ900"),
    plane("e190", "E190", "Embraer", 2005, 15_500_000, 100, 830, 4500, 1700, 3, .95, 3100, 4.3, "Embraer E190 KLM Cityhopper"),
    plane("e195e2", "E195-E2", "Embraer", 2019, 34_000_000, 132, 830, 4800, 1900, 4, .96, 3400, 4.3, "Embraer E195-E2"),
    plane("a220", "A220-300", "Airbus", 2016, 39_500_000, 145, 830, 6300, 1900, 5, .95, 3700, 4.5, "Airbus A220-300"),
    plane("a319", "A319-100", "Airbus", 1996, 9_800_000, 144, 830, 5800, 1850, 3, .94, 4300, 5.4, "Airbus A319 Brussels Airlines"),
    plane("b738", "737-800", "Boeing", 1998, 18_500_000, 189, 840, 5400, 2300, 2, .95, 4700, 5.7, "Boeing 737-800 Ryanair"),
    plane("a320", "A320-200", "Airbus", 1988, 16_000_000, 180, 830, 5700, 2100, 3, .95, 4600, 5.8, "Airbus A320-200 aircraft"),
    plane("a320neo", "A320neo", "Airbus", 2016, 54_000_000, 182, 840, 6300, 2100, 3, .97, 4300, 4.9, "Airbus A320neo"),
    plane("b38m", "737 MAX 8", "Boeing", 2017, 54_500_000, 189, 840, 6500, 2300, 3, .95, 4300, 5.0, "Boeing 737 MAX 8"),
    plane("a321neo", "A321neo", "Airbus", 2017, 66_000_000, 220, 840, 7400, 2300, 3, .96, 5000, 5.6, "Airbus A321neo"),
    plane("b763", "767-300ER", "Boeing", 1988, 15_500_000, 260, 850, 11000, 2700, 3, .91, 9000, 10.5, "Boeing 767-300ER", wide=True),
    plane("a333", "A330-300", "Airbus", 1994, 42_000_000, 300, 870, 11700, 2700, 4, .94, 11500, 11.8, "Airbus A330-300 Brussels Airlines", wide=True),
    plane("a339", "A330-900neo", "Airbus", 2018, 118_000_000, 310, 875, 13300, 2700, 4, .95, 11800, 10.6, "Airbus A330-941 TAP", wide=True),
    plane("b789", "787-9 Dreamliner", "Boeing", 2014, 138_000_000, 290, 900, 14000, 2800, 5, .94, 12500, 10.8, "Boeing 787-9", wide=True),
    plane("a359", "A350-900", "Airbus", 2015, 158_000_000, 315, 905, 15000, 2700, 5, .96, 13000, 11.2, "Airbus A350-900", wide=True),
]

ALL = TRAINS + TRAMS + BUSES + PLANES

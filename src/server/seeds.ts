import type { StoreSize } from "@/model";

export type SeedStore = {
  country: string;
  host: string;
  name: string;
  tags: string;
  domain: string;
  size: StoreSize;
};

const rawSeeds: Array<[string, string, string, string, StoreSize]> = [
  // --- UK clothing & apparel (small / mid Shopify stores first) ---
  ["GB", "www.hebtro.co", "HebTroCo", "clothing apparel trousers menswear shopify", "small"],
  ["GB", "www.uskees.com", "Uskees", "clothing apparel workwear fashion shopify", "small"],
  ["GB", "www.kestin.co", "Kestin", "clothing apparel menswear fashion shopify", "small"],
  ["GB", "www.communityclothing.co.uk", "Community Clothing", "clothing apparel fashion knitwear shopify", "small"],
  ["GB", "www.albaray.co.uk", "Albaray", "clothing apparel womenswear fashion dresses shopify", "small"],
  ["GB", "www.damsonmadder.com", "Damson Madder", "clothing apparel fashion dresses shopify", "small"],
  ["GB", "www.ninetypercent.com", "Ninety Percent", "clothing apparel sustainable fashion shopify", "small"],
  ["GB", "www.percivalclo.com", "Percival", "clothing apparel menswear fashion shopify", "mid"],
  ["GB", "www.waxlondon.com", "Wax London", "clothing apparel menswear overshirts shopify", "mid"],
  ["GB", "www.oliverspencer.co.uk", "Oliver Spencer", "clothing apparel menswear fashion shopify", "mid"],
  ["GB", "www.passenger-clothing.com", "Passenger Clothing", "clothing apparel outdoor fashion shopify", "mid"],
  ["GB", "www.finisterre.com", "Finisterre", "clothing apparel outdoor knitwear fashion shopify", "mid"],
  ["GB", "www.sunspel.com", "Sunspel", "clothing apparel basics menswear fashion shopify", "mid"],
  ["GB", "www.pangaia.com", "Pangaia", "clothing apparel sustainable fashion shopify", "large"],
  ["GB", "www.gymshark.com", "Gymshark", "fitness clothing fashion apparel activewear shopify", "large"],

  // --- US clothing & apparel (small / mid Shopify stores first) ---
  ["US", "www.imogeneandwillie.com", "Imogene + Willie", "clothing apparel denim fashion shopify", "small"],
  ["US", "www.3sixteen.com", "3sixteen", "clothing apparel denim menswear fashion shopify", "small"],
  ["US", "www.corridornyc.com", "Corridor NYC", "clothing apparel menswear fashion shirts shopify", "small"],
  ["US", "www.richer-poorer.com", "Richer Poorer", "clothing apparel basics fashion loungewear shopify", "small"],
  ["US", "www.alexmill.com", "Alex Mill", "clothing apparel fashion knitwear shirts shopify", "small"],
  ["US", "www.roark.com", "Roark", "clothing apparel outdoor menswear fashion shopify", "small"],
  ["US", "www.byltbasics.com", "BYLT Basics", "clothing apparel basics menswear fashion shopify", "mid"],
  ["US", "www.cutsclothing.com", "Cuts Clothing", "clothing apparel basics fashion shopify", "mid"],
  ["US", "www.tenthousand.cc", "Ten Thousand", "clothing apparel activewear fitness fashion shopify", "mid"],
  ["US", "www.buckmason.com", "Buck Mason", "clothing apparel basics menswear fashion shopify", "mid"],
  ["US", "www.taylorstitch.com", "Taylor Stitch", "clothing apparel menswear denim fashion shopify", "mid"],
  ["US", "www.outerknown.com", "Outerknown", "clothing apparel sustainable fashion shopify", "mid"],
  ["US", "www.marinelayer.com", "Marine Layer", "clothing apparel casual fashion shopify", "mid"],
  ["US", "www.fahertybrand.com", "Faherty Brand", "clothing apparel casual fashion shopify", "mid"],
  ["US", "www.pact.com", "Pact", "clothing apparel organic cotton fashion shopify", "mid"],
  ["US", "www.cotopaxi.com", "Cotopaxi", "clothing apparel outdoor fashion shopify", "mid"],
  ["US", "www.vuoriclothing.com", "Vuori", "clothing apparel activewear fashion shopify", "large"],
  ["US", "www.allbirds.com", "Allbirds", "shoes clothing fashion apparel sustainable shopify", "large"],
  ["US", "www.everlane.com", "Everlane", "clothing fashion apparel shopify", "large"],

  // --- CA / EU clothing & apparel ---
  ["CA", "www.kotn.com", "Kotn", "clothing apparel cotton basics fashion shopify", "mid"],
  ["CA", "www.reigningchamp.com", "Reigning Champ", "clothing apparel athletic menswear fashion shopify", "mid"],
  ["CA", "www.tentree.com", "Tentree", "clothing apparel sustainable fashion shopify", "mid"],
  ["DK", "www.colorfulstandard.com", "Colorful Standard", "clothing apparel basics organic fashion shopify", "mid"],
  ["DK", "www.knowledgecottonapparel.com", "KnowledgeCotton Apparel", "clothing apparel sustainable fashion shopify", "small"],
  ["FR", "www.drapeau-noir.fr", "Drapeau Noir", "clothing apparel menswear fashion shopify", "small"],
  ["FR", "www.sezane.com", "Sézane", "fashion clothing apparel", "large"],
  ["DE", "www.armedangels.com", "Armedangels", "sustainable fashion clothing apparel", "mid"],

  // --- Skincare & beauty (small / mid Shopify stores first) ---
  ["GB", "www.lixirskin.co.uk", "Lixirskin", "skincare cosmetics beauty serum shopify", "small"],
  ["GB", "www.upcirclebeauty.com", "UpCircle Beauty", "skincare cosmetics beauty natural shopify", "small"],
  ["GB", "www.evolvebeauty.co.uk", "Evolve Organic Beauty", "skincare cosmetics beauty organic shopify", "small"],
  ["GB", "www.oskiaskincare.com", "Oskia Skincare", "skincare cosmetics beauty serum shopify", "mid"],
  ["GB", "www.paiskincare.com", "Pai Skincare", "skincare cosmetics beauty sensitive shopify", "mid"],
  ["GB", "www.facetheory.com", "Facetheory", "skincare cosmetics beauty shopify", "mid"],
  ["GB", "www.theinkeylist.com", "The Inkey List", "skincare cosmetics beauty shopify", "mid"],
  ["GB", "www.medik8.com", "Medik8", "skincare cosmetics beauty shopify", "mid"],
  ["GB", "www.beautypie.com", "Beauty Pie", "skincare cosmetics beauty shopify", "large"],
  ["GB", "www.skinandme.com", "Skin + Me", "skincare cosmetics beauty", "mid"],
  ["US", "www.dieuxskin.com", "Dieux Skin", "skincare cosmetics beauty moisturizer shopify", "small"],
  ["US", "www.experimentbeauty.com", "Experiment Beauty", "skincare cosmetics beauty serum shopify", "small"],
  ["US", "www.stratiaskin.com", "Stratia Skin", "skincare cosmetics beauty moisturizer shopify", "small"],
  ["US", "www.cocokind.com", "Cocokind", "skincare cosmetics beauty shopify", "mid"],
  ["US", "www.versedskin.com", "Versed Skin", "skincare cosmetics beauty shopify", "mid"],
  ["US", "www.byoma.com", "BYOMA", "skincare cosmetics beauty shopify", "mid"],
  ["US", "www.meritbeauty.com", "MERIT Beauty", "skincare beauty makeup cosmetics shopify", "mid"],
  ["US", "www.summerfridays.com", "Summer Fridays", "skincare cosmetics beauty shopify", "mid"],
  ["US", "www.herbivorebotanicals.com", "Herbivore Botanicals", "skincare cosmetics beauty shopify", "mid"],
  ["US", "supergoop.com", "Supergoop!", "skincare beauty sunscreen shopify", "large"],
  ["US", "www.glossier.com", "Glossier", "skincare beauty makeup shopify", "large"],
  ["US", "www.tatcha.com", "Tatcha", "skincare cosmetics beauty shopify", "large"],
  ["CA", "www.consonantskincare.com", "Consonant Skin+Care", "skincare cosmetics beauty shopify", "small"],
  ["FR", "www.typology.com", "Typology", "skincare cosmetics beauty", "mid"],
  ["DE", "www.babor.com", "Babor", "skincare cosmetics beauty", "large"],

  // --- Other e-commerce categories ---
  ["IE", "bread41.ie", "Bread 41", "bread bakery cafe", "small"],
  ["IE", "www.buttercrust.ie", "Buttercrust", "bakery", "small"],
  ["US", "www.magnoliabakery.com", "Magnolia Bakery", "cakes bakery", "mid"],
  ["US", "tartinebakery.com", "Tartine Bakery", "bread bakery coffee cafe", "mid"],
  ["GB", "www.gails.com", "Gail’s", "bread bakery coffee cafe", "mid"],
  ["GB", "www.hummingbirdbakery.com", "The Hummingbird Bakery", "bakery cakes", "mid"],
  ["US", "www.stumptowncoffee.com", "Stumptown Coffee Roasters", "coffee cafe roaster", "mid"],
  ["GB", "www.pactcoffee.com", "Pact Coffee", "coffee roaster", "small"],
  ["CA", "www.kickinghorsecoffee.com", "Kicking Horse Coffee", "coffee roaster", "mid"],
  ["CA", "openfarmpet.com", "Open Farm", "pet food dog cat shopify", "mid"],
  ["US", "www.thehonestkitchen.com", "The Honest Kitchen", "organic pet food dog cat", "mid"],
  ["US", "www.freshpet.com", "Freshpet", "pet food dog cat", "large"],
  ["US", "www.chewy.com", "Chewy", "organic pet food dog cat supplies", "large"],
  ["GB", "www.lilyskitchen.co.uk", "Lily’s Kitchen", "organic pet food dog cat", "mid"],
  ["GB", "www.beco.co.uk", "Beco", "pet food dog cat shopify", "small"],
  ["US", "www.westelm.com", "West Elm", "furniture home decor", "large"],
  ["GB", "www.heals.com", "Heal’s", "furniture home decor", "mid"],
  ["US", "www.1800flowers.com", "1-800-Flowers", "florist flowers", "large"],
  ["GB", "www.bloomandwild.com", "Bloom & Wild", "florist flowers", "mid"],
];

export const seeds: SeedStore[] = rawSeeds.map(([country, host, name, tags, size]) => ({
  country,
  host,
  name,
  tags,
  size,
  domain: host.replace(/^www\./, ""),
}));

// A creator's niche, deep (owner, Dec 2026: "10 tech creators and I can't tell which one is handhelds, which one is
// PC, which one is laptops"). Pure — shared by youtube-sync (Quick fill / refresh) and the app.
//
//   • halal niches only: no music and no gym. A channel that is mostly music or gym content gets no niche and an
//     `avoid` note instead, so you see it before you reach out.
//   • every niche has deep sub-niches; related subs share a group ("Gaming hardware" = handhelds, gaming PCs,
//     gaming laptops, PC parts).
//   • each video is judged on its own (title first, its tags second), then the channel is labelled by how
//     concentrated it is:
//       one sub ≥ 55 % of its niche's videos           → that sub        ("Tech · Handhelds")
//       one group ≥ 65 %                                → the group       ("Tech · Gaming hardware")
//       two subs ≥ 70 % together, the 2nd ≥ 20 %       → both            ("Tech · Laptops & Mini PCs")
//       spread over many                                → the niche alone ("Tech")
//   • a hardware sub beats a game name in the same title ("Elden Ring on Steam Deck" is a handheld video).

export type Sub = { key: string; label: string; words: RegExp; group?: string; prio?: number };
export type Niche = { key: string; label: string; topics?: RegExp; words: RegExp; groups?: Record<string, string>; subs: Sub[] };

const W = (list: string) => new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${list})(?=$|[^\\p{L}\\p{N}])`, "iu");
const S = (key: string, label: string, words: string, group?: string, prio?: number): Sub => ({ key, label, words: W(words), ...(group ? { group } : {}), ...(prio ? { prio } : {}) });

export const NICHES: Niche[] = [
  { key: "tech", label: "Tech", topics: /technology|computer|consumer_electronics|mobile_phone|smartphone/i,
    words: W("tech|gadgets?|unboxing|laptops?|iphone|android|smartphones?|pc build|gpu|cpu|software|headphones|keyboards?|monitors?|setup tour"),
    groups: { gaming_hw: "Gaming hardware", computers: "Computers", apple: "Apple", phones: "Phones", desk: "Desk & peripherals", software: "Software & AI", home: "Smart home & networking" },
    subs: [
      S("handhelds", "Handhelds", "steam deck\\w*|rog ally\\w*|ally x|legion go\\w*|msi claw|ayaneo\\w*|gpd win\\w*|onexplayer|onexfly|handheld(?: gaming)?(?: pcs?)?|handhelds|switch oled|switch lite|anbernic|retroid|miyoo|ayn odin|odin 2|rp ?5|retro handhelds?|zotac zone", "gaming_hw", 1.4),
      S("gaming_pcs", "Gaming PCs", "gaming pcs?|pc builds?|build(?:ing)? (?:a|my|the|this) (?:gaming )?pc|budget (?:gaming )?pc|\\$\\d[\\d,]* (?:gaming )?pc|prebuilt|pre-built|sleeper pc|itx build|white build|dream pc|pc setup|custom pc|battlestation", "gaming_hw", 1.3),
      S("pc_parts", "PC parts & GPUs", "gpus?|graphics cards?|rtx ?\\d{4}|gtx ?\\d{3,4}|rx ?\\d{4}(?: ?xt)?|radeon|geforce|ryzen|core ultra|i[3579]-\\d{4,5}k?|x3d|motherboards?|ddr[45]|nvme|ssds?|psus?|power supply|aio|cpu coolers?|pc cases?|thermal paste|overclock\\w*|benchmarks?", "gaming_hw", 1.3),
      S("gaming_laptops", "Gaming laptops", "gaming laptops?|rog (?:zephyrus|strix|flow)|legion (?:pro|slim|\\d)|alienware|razer blade|msi (?:raider|titan|stealth|katana)|predator helios|omen (?:transcend|\\d)|tuf gaming", "gaming_hw", 1.4),
      S("consoles", "Consoles", "ps5 pro|ps5 slim|xbox series [xs]|switch 2|console (?:review|comparison|teardown)|best console|consoles", "gaming_hw", 1.1),
      S("laptops", "Laptops", "laptops?|notebooks?|ultrabooks?|chromebooks?|thinkpad|xps \\d+|zenbook|vivobook|yoga slim|surface (?:laptop|pro)|framework laptop|spectre x360|swift go|matebook", "computers", 1.2),
      S("mini_pcs", "Mini PCs", "mini ?pcs?|nuc|beelink|minisforum|geekom|gmktec|chuwi|htpc|mac mini", "computers", 1.3),
      S("mac", "Mac", "macbook\\w*|imac|mac studio|mac pro|macos|apple silicon|m[1-5] (?:pro|max|ultra|chip)|final cut", "apple", 1.2),
      S("iphone", "iPhone & iOS", "iphone\\w*|ios \\d+|ios tips|apple intelligence", "apple", 1.1),
      S("ipad", "iPad & tablets", "ipad\\w*|tablets?|galaxy tab|pixel tablet|e-?readers?|kindle|kobo|remarkable|boox|e-?ink", "apple", 1.1),
      S("apple_eco", "Apple ecosystem", "apple watch|airpods\\w*|vision pro|apple tv|homepod|apple ecosystem|wwdc|apple event", "apple"),
      S("android", "Android phones", "android|galaxy s\\d+|galaxy z|z fold\\d*|z flip\\d*|pixel \\d+|oneplus|xiaomi|redmi|poco|nothing phone|oppo|vivo x|honor magic|motorola|foldables?", "phones", 1.1),
      S("budget_phones", "Budget phones", "budget phones?|cheap phones?|phones? under \\$?\\d+|best budget (?:phone|smartphone)", "phones", 1.2),
      S("phone_cameras", "Phone cameras", "camera test|camera comparison|phone camera|shot on (?:iphone|pixel|galaxy)", "phones", 1.2),
      S("wearables", "Smartwatches & wearables", "smart ?watch\\w*|galaxy watch|pixel watch|garmin|fitbit|oura|whoop|smart rings?|wearables?"),
      S("audio", "Headphones & audio", "headphones?|earbuds|iems?|in-ear monitors?|speakers?|soundbars?|dacs?|audiophile|noise cancell\\w*|sony wh|bose|sennheiser|hifi|hi-fi"),
      S("keyboards", "Keyboards", "keyboards?|keycaps?|keyboard switches|mechanical keyboard|hall effect|tkl|\\d\\d% keyboard|keychron|wooting|custom keyboard|keeb\\w*|thock", "desk", 1.3),
      S("mice", "Mice", "gaming mouse|mouse review|mice|mousepads?|mouse ?pad|finalmouse|lamzu|pulsar|superlight|viper v\\d|deathadder", "desk", 1.3),
      S("monitors", "Monitors", "monitors?|oled monitor|ultrawide|qd-?oled|mini-?led|\\d{3}hz|portable monitor", "desk", 1.2),
      S("desk_setups", "Desk setups", "desk setups?|setup tour|desk tour|desk makeover|cable management|standing desk|desk accessories|workspace|home office setup|setup wars", "desk", 1.2),
      S("smart_home", "Smart home", "smart home|home assistant|homekit|alexa|google home|robot vacuums?|smart locks?|smart plugs?|matter|home automation|video doorbells?", "home", 1.2),
      S("home_lab", "Home lab & networking", "home ?lab|home ?server|nas|unraid|truenas|proxmox|plex server|self-?host\\w*|raspberry pi|routers?|mesh wi-?fi|wi-?fi \\d|networking|ethernet|ubiquiti|unifi", "home", 1.3),
      S("ai", "AI tools", "ai tools?|chatgpt|openai|gpt-?\\d\\w*|claude|gemini|llms?|midjourney|copilot|ai agents?|stable diffusion|ai video|ai images?|perplexity|artificial intelligence|ai", "software", 1.1),
      S("software", "Software & apps", "software|apps? (?:review|for)|best apps|chrome extensions?|browser|mac apps?|iphone apps?|android apps?|windows (?:1[01]|tips|tricks|settings)|excel|productivity apps?", "software"),
      S("coding", "Coding & programming", "coding|programming|programmer|developer|python|javascript|typescript|react|rust lang|golang|c\\+\\+|leetcode|web dev\\w*|software engineer\\w*|devops|full ?stack", "software", 1.3),
      S("linux", "Linux", "linux|ubuntu|arch linux|fedora|debian|distro\\w*|kde|gnome|steamos", "software", 1.3),
      S("cyber", "Cybersecurity & privacy", "cyber ?security|hacking|hackers?|ethical hack\\w*|pentest\\w*|malware|privacy|vpns?|scams? (?:exposed|calls?)|password managers?|kali", "software", 1.2),
      S("charging", "Chargers & power banks", "chargers?|power banks?|gan charger|magsafe|wireless charg\\w*|usb-?c (?:cables?|hubs?)|docking stations?|anker|ugreen"),
      S("gadgets", "Gadgets & finds", "gadgets?|amazon finds|tech under \\$?\\d+|cool tech|weird tech|tech gifts?|aliexpress (?:tech|finds)|temu tech|must-?have tech"),
      S("tech_news", "Tech news", "tech news|leaks?|rumou?rs?|announced|keynote|launch event|event recap|this week in tech|weekly tech"),
      S("retro_tech", "Retro tech", "retro tech|vintage computers?|old computers?|windows (?:95|98|xp)|crt tv|90s tech|y2k tech|ipod classic|walkman"),
      S("drones_tech", "Drones", "drones?|fpv|dji (?:mini|air|mavic|avata|neo|flip)|quadcopters?"),
      S("tech_repair", "Repair & teardowns", "teardown|repair(?:ing)?|fixing (?:a|my|this)|broken (?:phone|laptop|console)|refurbish\\w*|board repair|screen replacement|right to repair"),
    ] },

  { key: "gaming", label: "Gaming", topics: /video_game|action_game|role-playing_video_game|strategy_video_game|action-adventure_game|sports_game|simulation_video_game|puzzle_video_game|casual_game|racing_video_game/i,
    words: W("gaming|gameplay|gamer|playthrough|walkthrough|let'?s play|speedrun\\w*|esports?|game|games|boss fight|dlc|patch notes"),
    groups: { sandbox: "Sandbox & kids' games", shooters: "Shooters", rpg: "RPGs", sims: "Strategy & sims", platform: "Platforms", scene: "Game news & esports" },
    subs: [
      S("minecraft", "Minecraft", "minecraft|hypixel|bedwars|skyblock|redstone|hardcore minecraft", "sandbox", 1.2),
      S("roblox", "Roblox", "roblox|blox fruits|brookhaven|adopt me|bloxburg|doors roblox", "sandbox", 1.2),
      S("fortnite", "Fortnite", "fortnite|zero build|battle pass fortnite", "shooters", 1.2),
      S("cod", "Call of Duty", "call of duty|cod|warzone|black ops|modern warfare|mw[23]|dmz", "shooters", 1.2),
      S("tactical", "Tactical shooters", "valorant|cs2|counter-?strike|csgo|rainbow six|r6|siege|tarkov|escape from tarkov|arma|squad game|ready or not", "shooters", 1.2),
      S("battle_royale", "Battle royales", "apex legends|apex|pubg|battle royale|the finals|naraka", "shooters", 1.1),
      S("open_world", "GTA & open world", "gta\\s?(?:5|6|v|vi|online|rp)?|grand theft auto|red dead|rdr2|open world|cyberpunk|starfield|assassin'?s creed|far cry", undefined, 1.1),
      S("rpg", "RPGs & souls-likes", "elden ring|dark souls|souls-?like|bloodborne|sekiro|baldur'?s gate|skyrim|witcher|final fantasy|ffxiv|persona|diablo|path of exile|poe ?2|rpg|jrpg|monster hunter", "rpg", 1.1),
      S("mmo", "MMOs", "mmo\\w*|world of warcraft|wow classic|runescape|osrs|guild wars|lost ark|new world|black desert|albion", "rpg", 1.2),
      S("moba", "MOBAs", "league of legends|lol ranked|dota ?2?|smite|deadlock|mobile legends|moba", "rpg", 1.2),
      S("survival_games", "Survival & crafting games", "survival game|rust (?:base|raid|wipe)|ark survival|dayz|valheim|7 days to die|the forest|sons of the forest|palworld|subnautica|enshrouded|project zomboid", undefined, 1.2),
      S("horror", "Horror games", "horror games?|scary games?|fnaf|five nights|resident evil|silent hill|outlast|phasmophobia|lethal company|indie horror", undefined, 1.1),
      S("strategy", "Strategy & 4X", "strategy games?|civilization|civ [67]|total war|age of empires|aoe ?[24]|stellaris|hearts of iron|hoi4|europa universalis|crusader kings|rts|starcraft|4x", "sims", 1.2),
      S("sim_games", "Simulators & builders", "simulator|sim games?|cities skylines|city builder|euro truck|ets2|flight sim\\w*|msfs|farming simulator|planet coaster|factorio|satisfactory|the sims|stardew", "sims", 1.2),
      S("racing_games", "Racing games & sim racing", "forza|gran turismo|iracing|assetto corsa|f1 2\\d|f1 \\d\\d game|need for speed|the crew|sim ?racing|racing sim|racing wheel|direct drive|fanatec|moza", "sims", 1.2),
      S("sports_games", "Sports games", "ea ?fc|fifa \\d\\d|fut|ultimate team|madden|nba 2k\\d*|2k\\d\\d|mlb the show|nhl \\d\\d|efootball|rocket league", undefined, 1.2),
      S("nintendo", "Nintendo", "nintendo|zelda|tears of the kingdom|mario|smash bros|kirby|metroid|animal crossing|splatoon|switch games?", "platform", 1.1),
      S("pokemon", "Pokémon", "pok[eé]mon|nuzlocke|shiny hunt\\w*", "platform", 1.3),
      S("playstation", "PlayStation", "playstation|ps5 games?|ps plus|god of war|spider-?man|last of us|ghost of|horizon (?:forbidden|zero)", "platform"),
      S("xbox", "Xbox & Game Pass", "xbox|game pass|halo|gears of war|forza horizon", "platform"),
      S("pc_gaming", "PC gaming", "pc gaming|steam (?:sale|games|next fest)|graphics settings|fps test|best settings|pc port|mods?|modding|nexus mods", "platform", 1.1),
      S("mobile_games", "Mobile games", "mobile games?|mobile gaming|clash royale|clash of clans|brawl stars|genshin|honkai|pubg mobile|cod mobile|free fire|mobile legends|gacha", "platform", 1.2),
      S("vr", "VR gaming", "vr|virtual reality|quest [23s]|meta quest|psvr\\s?2?|vision pro games|beat saber|half-life alyx", "platform", 1.3),
      S("retro_gaming", "Retro gaming", "retro gaming|retro games?|snes|n64|gamecube|game ?boy|sega|dreamcast|ps1|ps2|emulat\\w+|arcade|crt", "platform", 1.2),
      S("indie", "Indie games", "indie games?|indie dev|hidden gems?|roguelikes?|roguelites?|metroidvania|hollow knight|hades|balatro|celeste", undefined, 1.1),
      S("speedrun", "Speedrunning", "speedrun\\w*|any%|world record|wr (?:run|attempt)|glitchless|tas", "scene", 1.3),
      S("esports", "Esports & pro play", "esports?|tournament|pro player|pro scene|vct|lan event|grand finals|worlds \\d{4}|major (?:qualifier|final)", "scene", 1.2),
      S("game_news", "Game news & reviews", "game reviews?|gaming news|review in progress|should you buy|is it worth it|first impressions|state of play|nintendo direct|summer game fest|the game awards|trailer reaction", "scene", 1.1),
      S("game_dev", "Game development", "game dev\\w*|devlog|unity (?:tutorial|game)|unreal engine|godot|making a game|indie developer", "scene", 1.3),
    ] },

  { key: "cars", label: "Cars", topics: /vehicle|automobile|motorsport/i,
    words: W("cars?|supercars?|evs?|tesla|bmw|porsche|ferrari|lamborghini|drive|driving|engine|trucks?|vehicle|automotive"),
    groups: { buying: "Reviews & buying", fixing: "Repair & mods", racing: "Motorsport", two: "Two wheels" },
    subs: [
      S("ev", "Electric cars", "evs?|electric cars?|electric vehicles?|tesla|model [3ysx]|cybertruck|rivian|lucid|polestar|byd|ioniq|mach-?e|range test|fsd|ev charging|supercharg\\w*", undefined, 1.2),
      S("supercars", "Supercars & luxury", "supercars?|hypercars?|ferrari|lamborghini|mclaren|bugatti|koenigsegg|pagani|rolls-?royce|bentley|aston martin|luxury cars?", "buying", 1.2),
      S("car_reviews", "Car reviews", "car reviews?|test drive|walkaround|pov drive|0-60|daily driver|in-?depth review|first drive", "buying", 1.1),
      S("car_buying", "Buying & used cars", "buying (?:a|my) (?:used |new )?cars?|used cars?|car auctions?|copart|iaai|dealerships?|car dealer|car prices|car buying|negotiat\\w+ (?:a|the) car|cheapest cars?", "buying", 1.2),
      S("detailing", "Detailing & car care", "detailing|car wash|ceramic coating|ppf|paint correction|interior clean\\w*|dirtiest car|deep clean", undefined, 1.3),
      S("car_mods", "Mods & tuning", "car mods?|modified|tuning|turbo\\w*|exhaust|intake|coilovers?|widebody|stance\\w*|dyno|tune(?:d)? (?:my|the)", "fixing", 1.2),
      S("project_cars", "Project cars & rebuilds", "project car|rebuild\\w*|rebuilt|wrecked|salvage|restor\\w+ (?:a|my|the)? ?(?:car|truck)|barn find|will it run|engine swap|engine build", "fixing", 1.3),
      S("mechanic", "Repair & mechanics", "mechanic|repair (?:my|the)? ?car|oil change|brake (?:job|pads)|check engine|diagnos\\w+|scanner|car repair|how to fix", "fixing", 1.2),
      S("jdm", "JDM & imports", "jdm|skyline|gt-?r|supra|silvia|s13|s14|s15|rx-?7|civic type r|evo (?:ix|x)|wrx sti|mx-?5|miata|kei cars?", undefined, 1.2),
      S("trucks_offroad", "Trucks & off-road", "trucks?|pickup|f-?150|silverado|ram 1500|tacoma|4x4|off-?road\\w*|lifted|jeep|wrangler|bronco|rock crawl\\w*|mudding|overland\\w*", undefined, 1.1),
      S("classic_cars", "Classic cars", "classic cars?|vintage cars?|muscle cars?|hot rods?|restomod|old school cars?", undefined, 1.2),
      S("motorsport", "Motorsport & F1", "f1|formula ?1|motorsport|nascar|le mans|indycar|wrc|rally|track days?|drift\\w*|karting|grand prix", "racing", 1.2),
      S("motorcycles", "Motorcycles", "motorcycles?|motorbikes?|sport ?bikes?|harley|ducati|kawasaki|yamaha r\\d|ktm|dirt ?bikes?|motovlog\\w*|motocross|supermoto", "two", 1.3),
      S("e_mobility", "E-bikes & scooters", "e-?bikes?|electric bikes?|electric scooters?|e-?scooters?|onewheel|electric skateboards?|electric unicycles?|euc", "two", 1.3),
      S("car_tech", "Car tech & accessories", "dash ?cams?|carplay|android auto|car gadgets?|car accessories|tesla accessories|car audio|subwoofers?", undefined, 1.2),
      S("driving", "Driving & road safety", "driving test|driving lessons?|learner driver|road rage|dashcam (?:compilation|footage)|bad drivers|driving tips", undefined, 1.2),
      S("car_news", "Car news", "car news|automotive news|recall|new model (?:revealed|announced)|auto show", undefined, 1.1),
    ] },

  { key: "outdoors", label: "Outdoors & survival", topics: /outdoor|hiking|camping|fishing|hunting/i,
    words: W("outdoors?|camping|wilderness|backcountry|bushcraft|survival|hiking|fishing|hunting|forest|woods|tents?|overnight"),
    groups: { camp: "Camping & bushcraft", water: "Fishing & water", trail: "Hiking & mountains", land: "Off-grid & wild food" },
    subs: [
      S("camping", "Camping", "camping|camp ?site|tent camping|solo camping|car camping|winter camping|rain camping|camping (?:gear|trip|in)|overnight (?:in|camp)|hammock camping|hot tent", "camp", 1.2),
      S("bushcraft", "Bushcraft", "bushcraft|shelter build\\w*|debris shelter|lean-?to|fire ?(?:starting|steel|by friction)|ferro rod|primitive (?:skills|technology|tools)|log cabin build\\w*|dugout", "camp", 1.3),
      S("survival", "Survival & prepping", "survival(?! (?:game|mode|horror))|survive \\d+ (?:days|hours)|prepp(?:er|ing)|bug ?out bag|emergency kit|edc kit|stranded|lost in the|72 hours? (?:in|alone)|wilderness survival", "camp", 1.3),
      S("overlanding", "Overlanding & car camping", "overland\\w*|car camping|truck camping|rooftop tents?|4x4 camping|vehicle camping|truck bed camp\\w*", "camp", 1.3),
      S("hiking", "Hiking & backpacking", "hiking|hike|backpacking|thru-?hik\\w*|trail|appalachian trail|pct|ultralight|day hike|summit", "trail", 1.2),
      S("climbing", "Climbing & mountaineering", "climbing|bouldering|mountaineering|alpine|via ferrata|everest|ice climbing|rope access", "trail", 1.3),
      S("fishing", "Fishing", "fishing|fish(?:ed)? (?:for|with)|bass fishing|fly fishing|carp|catch and (?:cook|release)|lures?|baitcast\\w*|ice fishing|surf fishing|pike|trout|catfish|kayak fishing|spearfishing|deep sea fishing", "water", 1.3),
      S("kayaking", "Kayaking & canoeing", "kayak\\w*|canoe\\w*|paddl\\w+|sup board|packraft\\w*|river trip", "water", 1.2),
      S("hunting", "Hunting & archery", "hunting|hunt(?:ed)? (?:for|a|the)|deer season|whitetail|elk|duck hunt\\w*|bowhunt\\w*|archery|compound bow|recurve|trapping", "land", 1.3),
      S("foraging", "Foraging & wild food", "foraging|forage|wild (?:food|edibles|mushrooms)|mushroom hunt\\w*|edible plants|catch and cook|campfire cooking|cook(?:ing)? over (?:a )?fire|outdoor cooking", "land", 1.3),
      S("off_grid", "Off-grid living", "off-?grid|cabin life|living in the woods|tiny cabin|solar cabin|homestead cabin|remote cabin", "land", 1.2),
      S("knives_edc", "Knives & EDC", "knives|knife (?:review|sharpening|making)|pocket knife|folding knife|fixed blade|edc|everyday carry|flashlights?|multi-?tools?|sharpening|whetstone|axes?|hatchets?", undefined, 1.3),
      S("outdoor_gear", "Outdoor gear reviews", "outdoor gear|camping gear|backpacking gear|gear review|gear list|best (?:tent|sleeping bag|backpack)|sleeping bags?|sleeping pads?|camp stoves?|water filters?", undefined, 1.2),
      S("nature", "Nature & wildlife", "wildlife|nature walk|birdwatch\\w*|birding|national parks?|forest walk|nature documentary|animal tracking", undefined, 1.1),
      S("metal_detecting", "Metal detecting & treasure", "metal detect\\w*|treasure hunt\\w*|magnet fishing|relic hunt\\w*|beach detecting|found (?:gold|treasure)", undefined, 1.3),
    ] },

  { key: "food", label: "Food & cooking", topics: /food|cooking|recipe/i,
    words: W("recipes?|cooking|cook|baking|bake|food|kitchen|chef|meal|eating|restaurants?|taste|dishes?|dinner|lunch|breakfast"),
    groups: { make: "Cooking at home", eat: "Eating out & reviews", style: "Diets & cuisines" },
    subs: [
      S("halal_food", "Halal food", "halal (?:food|restaurants?|burgers?|meat|steaks?|snacks|street food|fried chicken|kfc|mcdonald'?s|options|eats|spots?|food tour|bbq)|zabiha|dhabiha|halal guys", "style", 1.5),
      S("recipes", "Recipes & home cooking", "recipes?|how to make|home ?made|easy dinner|one[- ]pot|weeknight|cook with me|what i cook", "make", 1.1),
      S("baking", "Baking & desserts", "baking|bake|cakes?|bread|sourdough|desserts?|cookies|pastr(?:y|ies)|croissants?|brownies|cheesecake|cupcakes?", "make", 1.2),
      S("bbq", "BBQ & grilling", "bbq|barbecue|grill\\w*|smoker|smoked (?:brisket|ribs)|brisket|traeger|kamado|wagyu|steak", "make", 1.2),
      S("meal_prep", "Meal prep & budget meals", "meal prep|budget meals?|cheap meals?|\\$\\d+ (?:meals?|a week)|grocery haul|feed a family|cooking on a budget|high protein meals?", "make", 1.2),
      S("healthy", "Healthy eating", "healthy (?:recipes?|meals?|eating|snacks?)|low[- ]calorie|clean eating|salads?|nutrition|gut health", "style", 1.1),
      S("vegan", "Vegan & plant-based", "vegan|plant[- ]based|vegetarian|tofu", "style", 1.2),
      S("world_cuisine", "World cuisines", "asian food|indian food|chinese food|korean food|japanese food|thai food|mexican food|italian food|turkish food|arabic food|middle eastern|pakistani|bangladeshi|afghan|biryani|kebabs?|ramen|sushi|tacos|pasta|curry|shawarma|dumplings", "style", 1.1),
      S("street_food", "Street food", "street food|food tour|food market|night market|food stalls?", "eat", 1.3),
      S("food_reviews", "Restaurant & food reviews", "food reviews?|restaurant reviews?|trying (?:every|the|all)|best (?:burger|pizza|restaurant)|michelin|rating (?:every|all)|fast food (?:review|ranking)|taste tests?", "eat", 1.2),
      S("mukbang", "Mukbang & food challenges", "mukbang|eating challenge|food challenge|eat (?:everything|it all)|spicy (?:noodle|challenge)|\\d+,?\\d* calories? challenge", "eat", 1.3),
      S("snacks", "Snacks & candy tests", "snacks?|candy|chocolate|chips|crisps|trying (?:american|japanese|british) snacks|snack box|soda", "eat", 1.1),
      S("coffee_tea", "Coffee & tea", "coffee|espresso|latte|barista|pour over|matcha|tea (?:review|ceremony|taste)|chai", "style", 1.2),
      S("kitchen_gear", "Kitchen gear & gadgets", "kitchen gadgets?|cookware|air fryers?|knife set|cast iron|blenders?|instant pot|ninja (?:creami|foodi)|kitchen tools?", "make", 1.2),
      S("food_asmr", "Cooking ASMR", "cooking asmr|asmr cooking|no talking|satisfying (?:cooking|food)", "make", 1.2),
    ] },

  { key: "travel", label: "Travel", topics: /tourism|travel/i,
    words: W("travel\\w*|trip|vacation|visiting|tour|abroad|country|city|hotel|flight|airport|explore|exploring"),
    groups: { style: "Travel styles", plan: "Travel tips & stays" },
    subs: [
      S("budget_travel", "Budget travel & backpacking", "budget travel|backpacking|hostels?|cheap (?:travel|flights?|country)|\\$\\d+ a day|travel(?:ing)? on a budget", "style", 1.3),
      S("luxury_travel", "Luxury travel & hotels", "luxury (?:hotel|resort|travel)|first class|business class|suite|5-?star|five[- ]star|private (?:jet|island)|overwater", "style", 1.3),
      S("flights", "Flights & airlines", "flights?|airlines?|trip report|economy class|premium economy|airport (?:lounge|review)|lounges?|aviation review", "plan", 1.2),
      S("city_guides", "City guides", "things to do|city guide|travel guide|where to (?:eat|stay)|first time in|\\d+ days? in|itinerary|must-?see", "plan", 1.2),
      S("van_life", "Van life & road trips", "van ?life|camper ?van|van build|road trip|rv life|motorhome|living in (?:a|my) van", "style", 1.3),
      S("muslim_travel", "Muslim-friendly travel", "halal travel|muslim travel|mosques? (?:of|in)|muslim[- ]friendly|ramadan in|eid in|travel(?:ing)? as a muslim", "style", 1.5),
      S("adventure_travel", "Adventure travel", "adventure travel|remote (?:island|village)|expedition|most dangerous|off the beaten path|unexplored|jungle trek", "style", 1.2),
      S("expat", "Living abroad & nomads", "living in|moving to|expat|digital nomad|cost of living|life in (?:dubai|japan|turkey)|relocat\\w+", "plan", 1.2),
      S("travel_tips", "Travel tips & packing", "travel tips|travel hacks?|packing|carry[- ]on|luggage|what to pack|travel gear|esims?", "plan", 1.2),
      S("cruises", "Cruises", "cruise\\w*|cruise ship|royal caribbean|msc|carnival cruise", "style", 1.3),
      S("country_vlogs", "Country travel vlogs", "travel vlog|first impressions of|day in (?:tokyo|istanbul|dubai|london|paris|new york)|exploring (?:the|a)", "style", 1.0),
    ] },

  { key: "islam", label: "Islam & faith", topics: /religion|islam/i,
    words: W("islam\\w*|muslims?|allah|quran|qur'?an|prophet|sunnah|hadith|deen|dua|salah|masjid|mosque|ramadan|eid|jummah|ummah|sheikh|imam|dawah"),
    groups: { learn: "Islamic knowledge", life: "Muslim life" },
    subs: [
      S("quran", "Quran & recitation", "quran|qur'?an|tilawah|recitation|tafsir|tajweed|surah|juz|hifz|memoriz\\w+ (?:the )?quran", "learn", 1.4),
      S("lectures", "Lectures & reminders", "lectures?|reminders?|khutbah|bayan|islamic talk|sheikh|mufti|imam|motivational islamic|islamic reminder", "learn", 1.3),
      S("seerah", "Seerah & stories of the prophets", "seerah|stories of the prophets|prophet muhammad|sahaba|companions of the prophet|life of the prophet|prophets? (?:yusuf|musa|ibrahim|isa|nuh)", "learn", 1.4),
      S("islamic_history", "Islamic history", "islamic history|ottoman|caliphate|andalus\\w*|umayyad|abbasid|golden age of islam|salahuddin|saladin|mughal", "learn", 1.4),
      S("fiqh", "Fiqh & Q&A", "fiqh|fatwa|halal or haram|is it haram|is it halal|ruling on|ask (?:a|the) (?:sheikh|imam)|islamic q ?& ?a", "learn", 1.4),
      S("dawah", "Dawah & comparative religion", "dawah|da'?wah|speakers corner|comparative religion|christian (?:asks|debate)|atheist (?:asks|debate)|revert(?:ed)? (?:story|to islam)|convert(?:ed)? to islam|shahada", "learn", 1.4),
      S("hajj_umrah", "Hajj & Umrah", "hajj|umrah|makkah|mecca|madinah|medina|kaaba|haram (?:makki|nabawi)", "life", 1.5),
      S("ramadan", "Ramadan & Eid", "ramadan|iftar|suhoor|sehri|taraweeh|laylat al-?qadr|eid (?:al-?fitr|al-?adha|vlog|mubarak)|qurbani", "life", 1.4),
      S("muslim_life", "Muslim family & lifestyle", "muslim (?:family|couple|mom|dad|lifestyle|vlog)|day in the life of a muslim|hijabi|modest living|islamic parenting|muslim marriage", "life", 1.3),
      S("arabic", "Arabic learning", "learn arabic|arabic lessons?|arabic grammar|quranic arabic|nahw|sarf|madinah arabic", "learn", 1.4),
      S("islamic_kids", "Islamic kids' content", "islamic (?:cartoons?|kids|stories for kids)|muslim kids|kids quran|duas for kids", "life", 1.4),
    ] },

  { key: "education", label: "Education & science", topics: /knowledge|science|history|physics|astronomy|mathematics|biology|chemistry/i,
    words: W("explained|science|history|physics|math|space|engineering|documentary|how does|why do|lesson|learn|facts|theory"),
    groups: { sci: "Science", past: "History & geography", learn: "Study & skills" },
    subs: [
      S("physics", "Physics", "physics|quantum|relativity|black holes?|particle|einstein|thermodynamics", "sci", 1.3),
      S("chemistry", "Chemistry", "chemistry|chemical reactions?|elements|periodic table|molecules?|reactions? (?:with|of)", "sci", 1.3),
      S("biology", "Biology & medicine", "biology|cells?|dna|genetics|evolution|anatomy|human body|medical|medicine|doctor explains|diseases?|viruses?|bacteria|brain", "sci", 1.2),
      S("space", "Space & astronomy", "space|nasa|spacex|starship|planets?|universe|galax(?:y|ies)|astronomy|telescope|jwst|moon landing|mars|asteroids?|cosmos", "sci", 1.3),
      S("engineering", "Engineering & how things work", "engineering|how (?:it'?s|they'?re) made|how does .{1,30} work|mechanisms?|machines?|bridges?|megaprojects?|inventions?", "sci", 1.2),
      S("math", "Math", "math\\w*|calculus|algebra|geometry|equations?|proofs?|numbers?|puzzles? (?:math|logic)", "sci", 1.3),
      S("history", "History", "history|historical|ancient|medieval|ww[12]|world war|empires?|civilizations?|roman|egypt\\w*|vikings?|cold war", "past", 1.2),
      S("geography", "Geography & maps", "geography|maps?|countries ranked|borders?|flags?|geopolitics|mapping|every country", "past", 1.3),
      S("economics", "Economics explained", "economics|economy|inflation|recession|gdp|why (?:is|are) .{1,30} so (?:cheap|expensive)|supply chain", "past", 1.2),
      S("languages", "Language learning", "learn (?:spanish|french|german|japanese|korean|english|turkish|urdu|chinese|italian)|language learning|polyglot|fluent in|vocabulary|grammar lesson", "learn", 1.3),
      S("study", "Study tips & exams", "study (?:tips|with me|motivation)|exam (?:tips|prep)|how to study|gcse|a-?levels?|sat prep|ielts|medical school|university tips|studying", "learn", 1.2),
      S("documentary", "Documentaries", "documentary|full documentary|the story of|the rise and fall|what happened to|untold story|deep dive", undefined, 1.1),
      S("psychology", "Psychology & mind", "psychology|cognitive|behavio(?:u)?r(?:al)?|mindset science|neuroscience|why we", "sci", 1.2),
    ] },

  { key: "finance", label: "Finance & business", topics: /business|finance/i,
    words: W("money|investing|stocks?|business|entrepreneur|income|wealth|finance|financial|budget\\w*|side hustles?|sales|startup"),
    groups: { grow: "Investing & wealth", earn: "Earning & business" },
    subs: [
      S("halal_finance", "Halal & Islamic finance", "halal (?:investing|stocks|finance|income|money)|islamic finance|shariah[- ]compliant|riba|zakat|sukuk|interest[- ]free", "grow", 1.5),
      S("investing", "Investing & stocks", "investing|stocks?|etfs?|index funds?|dividends?|portfolio|s&p ?500|nasdaq|stock market|warren buffett|value investing", "grow", 1.2),
      S("personal_finance", "Personal finance & budgeting", "personal finance|budget\\w*|saving money|save money|frugal|debt free|emergency fund|net worth|financial freedom|fire movement|retire early", "grow", 1.2),
      S("real_estate", "Real estate", "real estate|property|properties|rental (?:property|income)|house hacking|landlord|airbnb (?:business|host)|flipping houses|home buying|mortgage[- ]free", "grow", 1.2),
      S("crypto", "Crypto", "crypto\\w*|bitcoin|btc|ethereum|blockchain|altcoins?|web3|solana", "grow", 1.2),
      S("ecommerce", "E-commerce & dropshipping", "e-?commerce|dropshipping|shopify|amazon fba|print on demand|etsy shop|online store|tiktok shop", "earn", 1.3),
      S("side_hustles", "Side hustles & making money online", "side hustles?|make money (?:online|from home)|passive income|work from home|\\$\\d+ a day|earn \\$|income streams?", "earn", 1.2),
      S("entrepreneurship", "Entrepreneurship & startups", "entrepreneur\\w*|startups?|founders?|business ideas?|small business|scaling|saas business|built a business|ceo", "earn", 1.2),
      S("marketing", "Marketing & growing on social", "marketing|social media growth|grow (?:on|your) (?:youtube|instagram|tiktok)|youtube (?:growth|algorithm|tips)|seo|copywriting|branding|personal brand|content strategy|faceless (?:channel|youtube)", "earn", 1.3),
      S("freelancing", "Freelancing & agencies", "freelanc\\w*|upwork|fiverr|clients?|agency (?:owner|business)|smma|consulting", "earn", 1.3),
      S("careers", "Careers & jobs", "careers?|job (?:interview|search|hunting)|resume|cv tips|linkedin tips|salary|promotion|quit my job|corporate|day in the life of a (?:software|data|lawyer|nurse)", "earn", 1.2),
      S("business_stories", "Business stories & breakdowns", "how .{1,25} makes money|business breakdown|case study|the rise of|why .{1,25} failed|business model|company (?:history|explained)", undefined, 1.2),
    ] },

  { key: "home", label: "DIY & home", topics: /hobby|home_improvement|do_it_yourself/i,
    words: W("diy|home|house|renovation|build|workshop|garden|tools?|project|makeover|restore|restoration"),
    groups: { make: "Making & building", house: "House & renovation", yard: "Garden & yard" },
    subs: [
      S("woodworking", "Woodworking", "woodworking|wood ?work|carpentry|joinery|lathe|wood turning|cnc router|epoxy (?:table|river)|furniture (?:build|making)", "make", 1.3),
      S("metalworking", "Metalworking & welding", "welding|welder|metalwork\\w*|blacksmith\\w*|forging|forge|machining|machinist|fabrication", "make", 1.3),
      S("3d_printing", "3D printing", "3d print\\w*|bambu|prusa|ender ?3|filament|resin printer|creality|elegoo|slicer", "make", 1.4),
      S("electronics_diy", "Electronics & Arduino", "arduino|esp32|soldering|electronics projects?|circuit|pcb|diy electronics|raspberry pi project", "make", 1.3),
      S("restoration", "Restoration", "restoration|restore|rusty|restoring|rescued|abandoned (?:tool|car|bike)", "make", 1.3),
      S("tools", "Tool reviews", "tool reviews?|power tools?|hand tools|impact driver|drills?|milwaukee|dewalt|makita|ryobi|harbor freight|toolbox|tool haul", "make", 1.3),
      S("renovation", "Home renovation", "renovation|renovat\\w+|remodel\\w*|fixer[- ]upper|flip(?:ping)? (?:a|the) house|kitchen remodel|bathroom remodel|drywall|tiling|tile install\\w*|flooring", "house", 1.3),
      S("home_repair", "Home repair & how-to", "plumbing|electrical (?:work|wiring)|how to (?:fix|repair|install)|handyman|leaking|water heater|hvac", "house", 1.3),
      S("interior", "Interior design & decor", "interior design|home d[eé]cor|decorat\\w+|room makeover|room tour|home tour|apartment tour|aesthetic room|styling (?:my|a) (?:room|home)", "house", 1.2),
      S("cleaning", "Cleaning & organizing", "cleaning|clean with me|deep clean\\w*|organi[sz]\\w+|declutter\\w*|speed clean|cleaning motivation|laundry", "house", 1.3),
      S("tiny_homes", "Tiny homes & builds", "tiny (?:house|home)|cabin build|shed build|container home|building (?:a|my|our) (?:house|home|cabin)|self[- ]build", "house", 1.3),
      S("gardening", "Gardening", "gardening|garden(?:s)?|vegetable garden|raised beds?|growing (?:tomatoes|vegetables|food)|seeds?|compost\\w*|houseplants?|plant care|greenhouse|permaculture", "yard", 1.3),
      S("lawn", "Lawn & yard", "lawn\\w*|mowing|mowers?|yard work|landscaping|overgrown|pressure wash\\w*|power wash\\w*|leaf blowers?", "yard", 1.3),
    ] },

  { key: "farming", label: "Farming & homesteading", topics: /agriculture|farm/i,
    words: W("farm\\w*|homestead\\w*|livestock|crops?|harvest|tractors?|chickens?|goats?|cattle|ranch"),
    subs: [
      S("homesteading", "Homesteading", "homestead\\w*|self[- ]sufficien\\w+|grow your own food|canning|preserving food|food storage|living off the land"),
      S("farm_life", "Farm life", "farm life|day on the farm|farming vlog|family farm|ranch life|dairy farm|harvest season"),
      S("livestock", "Livestock & poultry", "chickens?|backyard chickens|ducks|goats?|sheep|cattle|cows?|livestock|poultry|eggs"),
      S("tractors", "Tractors & machinery", "tractors?|john deere|kubota|combine harvester|farm equipment|machinery|excavators?|heavy equipment"),
      S("beekeeping", "Beekeeping", "beekeep\\w+|bees?|honey harvest|hives?|apiary"),
    ] },

  { key: "beauty", label: "Beauty & grooming", topics: /physical_attractiveness|cosmetics/i,
    words: W("makeup|skin ?care|beauty|grwm|get ready with me|hair|nails|grooming|fragrance|perfume"),
    subs: [
      S("skincare", "Skincare", "skin ?care|serums?|acne|spf|sunscreen|retinol|moisturi[sz]er|cleansers?|k-?beauty|glass skin|dermatologist", undefined, 1.2),
      S("makeup", "Makeup", "makeup|lipstick|foundation|eyeshadow|concealer|mascara|eyeliner|blush|contour|makeup tutorial", undefined, 1.2),
      S("haircare", "Haircare", "hair ?care|curls?|curly hair|hair routine|hair growth|hair loss|hair oil|hairstyles?|haircut", undefined, 1.1),
      S("mens_grooming", "Men's grooming & beards", "men'?s grooming|beards?|beard care|shav\\w+|trimmers?|barber\\w*|fade|skin fade|men'?s hair", undefined, 1.3),
      S("fragrance", "Fragrance", "fragrances?|perfumes?|colognes?|scents?|smell good|attar|oud|niche fragrance", undefined, 1.3),
      S("nails", "Nails", "nails|manicure|nail art|gel nails|press[- ]on", undefined, 1.3),
    ] },

  { key: "fashion", label: "Fashion & style", topics: /fashion/i,
    words: W("outfits?|haul|style|lookbook|fashion|try on|ootd|wardrobe|clothes|clothing|wear"),
    subs: [
      S("modest", "Modest fashion", "modest (?:fashion|outfits?|wear)|hijab\\w*|abaya|jilbab|niqab|thobe|jubba|kaftan|islamic (?:clothing|fashion)", undefined, 1.5),
      S("streetwear", "Streetwear & sneakers", "streetwear|sneakers?|jordan \\d+|jordans|yeezy|dunks?|new balance|sneaker (?:review|collection|haul)|resell\\w*|stockx|hype", undefined, 1.3),
      S("menswear", "Menswear", "menswear|men'?s (?:style|fashion|outfits?)|suits?|tailoring|old money|capsule wardrobe for men", undefined, 1.3),
      S("hauls", "Hauls & try-ons", "haul|try[- ]on|shein|zara haul|h&m|primark", undefined, 1.2),
      S("thrifting", "Thrifting & vintage", "thrift\\w*|vintage (?:clothing|haul|shopping)|depop|charity shop|goodwill|resale", undefined, 1.3),
      S("luxury_fashion", "Luxury fashion", "luxury|designer|louis vuitton|gucci|dior|hermes|prada|chanel|balenciaga|luxury haul", undefined, 1.2),
      S("watches", "Watches", "watch(?:es)? (?:review|collection)|wrist ?watch\\w*|rolex|seiko|omega|casio|g-?shock|tissot|horology|microbrand|dive watch", undefined, 1.4),
      S("jewelry", "Jewelry & accessories", "jewel(?:le)?ry|necklaces?|bracelets?|earrings|sunglasses|handbags?|wallets?|accessories haul", undefined, 1.1),
    ] },

  { key: "sports", label: "Sports", topics: /sport|association_football|basketball|american_football|baseball|cricket|golf|tennis|boxing|mixed_martial_arts|ice_hockey|wrestling/i,
    words: W("football|soccer|nba|basketball|nfl|cricket|golf|tennis|ufc|mma|boxing|premier league|highlights|match|sports?|athlete"),
    groups: { ball: "Ball sports", fight: "Combat & martial arts", ride: "Riding & boards" },
    subs: [
      S("football", "Football (soccer)", "football|soccer|premier league|champions league|la liga|serie a|bundesliga|messi|ronaldo|mbapp[eé]|haaland|world cup|euros?|transfer news|footballer", "ball", 1.2),
      S("basketball", "Basketball", "nba|basketball|lebron|curry|dunk|wnba|march madness|hoops|streetball", "ball", 1.3),
      S("american_football", "American football", "nfl|super bowl|quarterback|touchdown|college football|madden", "ball", 1.3),
      S("cricket", "Cricket", "cricket|ipl|test match|t20|odi|virat|babar", "ball", 1.4),
      S("tennis_golf", "Tennis & golf", "tennis|wimbledon|us open tennis|padel|pickleball|golf|pga|golf swing|driving range|liv golf", "ball", 1.3),
      S("combat", "Boxing & MMA", "ufc|mma|boxing|boxer|fight night|knockout|khabib|kickboxing|muay thai|bare knuckle", "fight", 1.3),
      S("martial_arts", "Martial arts & self-defence", "martial arts|karate|taekwondo|judo|bjj|jiu[- ]?jitsu|wrestling|self[- ]defen[cs]e|kung fu|grappling", "fight", 1.3),
      S("cycling", "Cycling", "cycling|road bike|gravel bike|mountain bik\\w+|mtb|tour de france|bike (?:ride|review)|bikepacking|bmx", "ride", 1.3),
      S("running", "Running", "running|marathon|5k|10k|half marathon|ultra ?marathon|running shoes|trail running", undefined, 1.2),
      S("swimming", "Swimming & water sports", "swimming|swim|surf\\w*|diving|scuba|freediving|sailing|jet ?ski|wakeboard", "ride", 1.2),
      S("boards", "Skating & snow sports", "skateboard\\w*|skate ?park|skating|snowboard\\w*|ski(?:ing)?|scooter tricks|parkour", "ride", 1.3),
      S("equestrian", "Horse riding", "horse riding|horseback|equestrian|horses?|show jumping|dressage", "ride", 1.3),
      S("sports_talk", "Sports news & analysis", "sports news|analysis|breakdown|reaction to|predictions?|power rankings|trade (?:news|deadline)|draft (?:picks?|analysis)", undefined, 1.1),
    ] },

  { key: "pets", label: "Pets & animals", topics: /pet|animal/i,
    words: W("pets?|animals?|cats?|kittens?|dogs?|puppy|puppies|birds?|aquarium|reptiles?|rescue"),
    subs: [
      S("cats", "Cats", "cats?|kittens?|kitty|catios?", undefined, 1.3),
      S("dogs", "Dogs & dog training", "dogs?|puppy|puppies|dog training|k9|doggo", undefined, 1.3),
      S("aquariums", "Aquariums & fish keeping", "aquariums?|fish tank|aquascap\\w*|fishkeeping|betta|planted tank|reef tank|cichlids?|shrimp tank", undefined, 1.4),
      S("birds", "Birds", "parrots?|budgies?|cockatiels?|birds?|pigeons?|aviary", undefined, 1.3),
      S("reptiles", "Reptiles & exotic pets", "reptiles?|snakes?|geckos?|bearded dragon|tortoises?|turtles?|exotic pets?|tarantulas?|frogs?", undefined, 1.4),
      S("rescue", "Animal rescue", "rescue(?:d)? (?:a|the|this)|animal rescue|stray|abandoned (?:dog|cat|kitten|puppy)|saved (?:a|this)", undefined, 1.3),
      S("wildlife", "Wildlife & nature", "wildlife|wild animals?|safari|animal facts|nature documentary|animal documentary", undefined, 1.2),
    ] },

  { key: "family", label: "Parenting & family", topics: /parenting|family/i,
    words: W("baby|pregnancy|pregnant|mom|dad|kids|toddler|family|newborn|parenting|children"),
    subs: [
      S("family_vlogs", "Family vlogs", "family vlog|our family|family of \\d|family day|family trip|family routine"),
      S("pregnancy_baby", "Pregnancy & baby", "pregnan\\w+|newborn|baby (?:essentials|registry|haul|update)|labor and delivery|birth vlog|postpartum|breastfeed\\w*"),
      S("parenting_tips", "Parenting tips", "parenting (?:tips|advice|hacks)|toddler (?:tips|tantrums)|raising (?:kids|children)|gentle parenting|sleep training"),
      S("homeschool", "Homeschooling", "homeschool\\w*|home education|learning at home|unschool\\w*"),
      S("kids_learning", "Kids' learning", "learning (?:colors|numbers|shapes|abc)|for kids|educational videos? for (?:kids|toddlers)|kids learn|preschool"),
      S("toys", "Toys & LEGO", "toys?|toy review|lego|playmobil|unboxing toys|kids toys|play doh|blind box"),
    ] },

  { key: "art", label: "Art & design", topics: /visual_arts|performing_arts/i,
    words: W("drawing|painting|art|animation|illustration|sketchbook|procreate|design|artist|craft\\w*"),
    subs: [
      S("drawing_painting", "Drawing & painting", "drawing|painting|sketchbook|watercolou?r|acrylic|oil painting|gouache|charcoal|pencil sketch", undefined, 1.2),
      S("calligraphy", "Calligraphy & lettering", "calligraphy|arabic calligraphy|lettering|hand lettering|fountain pen writing|penmanship", undefined, 1.5),
      S("digital_art", "Digital art", "procreate|digital art|photoshop painting|krita|clip studio|ipad art", undefined, 1.3),
      S("animation", "Animation", "animation|animated|animator|blender animation|2d animation|stop motion", undefined, 1.3),
      S("graphic_design", "Graphic design", "graphic design|logo design|branding design|typography|figma|illustrator|canva design|poster design|ui design|ux design", undefined, 1.3),
      S("3d_art", "3D art & Blender", "blender|3d model\\w*|3d art|zbrush|cinema 4d|3d render\\w*|unreal (?:render|scene)", undefined, 1.3),
      S("crafts", "Crafts & handmade", "crafts?|handmade|sewing|knitting|crochet|embroidery|pottery|ceramics|clay|resin art|candle making|soap making|leather ?craft|bookbinding|origami|papercraft", undefined, 1.3),
      S("architecture", "Architecture", "architecture|architect|buildings?|skyscrapers?|house design|floor plans?", undefined, 1.2),
    ] },

  { key: "film", label: "Photography & filmmaking", topics: /photography|film/i,
    words: W("photography|photographer|camera|filmmaking|cinematic|editing|lens|video|shoot|footage"),
    subs: [
      S("camera_gear", "Camera gear", "cameras?|lens(?:es)?|mirrorless|sony a7\\w*|fx3|fx30|zv-?e\\d+|canon r\\d+|lumix|fujifilm|x100\\w*|nikon z|camera review|gimbals?|tripods?|camera bags?", undefined, 1.3),
      S("photography", "Photography", "photography|photographer|street photography|portrait photography|landscape photography|photo walk|lightroom|film photography|35mm", undefined, 1.3),
      S("filmmaking", "Filmmaking", "filmmaking|cinematic|short film|b-?roll|cinematography|color grad\\w+|film(?:ing)? techniques?|music video shoot", undefined, 1.3),
      S("editing", "Video editing", "video editing|editing tutorial|premiere pro|davinci resolve|final cut|after effects|capcut|edit like", undefined, 1.4),
      S("drones_film", "Drone & aerial", "drone (?:shots?|footage|cinematic)|aerial (?:footage|photography|shots?)|fpv cinematic", undefined, 1.3),
      S("action_cams", "Action cameras & 360", "gopro|insta360|action cam\\w*|360 camera|osmo action|osmo pocket", undefined, 1.4),
      S("creator_tips", "YouTube & creator tips", "youtube tips|grow (?:on|your) youtube|youtube channel|thumbnails?|youtube setup|studio setup|streaming setup|content creator tips|faceless", undefined, 1.2),
    ] },

  { key: "growth", label: "Productivity & self-improvement",
    words: W("productivity|self[- ]improvement|habits?|discipline|motivation|routine|mindset|goals?|focus|journal\\w*"),
    subs: [
      S("productivity", "Productivity systems", "productivity|time management|notion|obsidian|second brain|to-?do|planner|deep work|pomodoro|getting things done", undefined, 1.3),
      S("self_improvement", "Self-improvement & habits", "self[- ]improvement|habits?|discipline|how to change your life|become (?:a better|the best)|level up your life|glow up", undefined, 1.2),
      S("books", "Books & reading", "books?|reading|book reviews?|booktube|what i read|reading list|book summary|audiobooks?", undefined, 1.2),
      S("minimalism", "Minimalism & simple living", "minimalis\\w+|simple living|slow living|declutter\\w*|less is more|essentialism", undefined, 1.3),
      S("study_with_me", "Study with me", "study with me|pomodoro study|study session|focus session|\\d+ hours? study", undefined, 1.4),
      S("journaling", "Journaling & planning", "journal\\w*|bullet journal|planner setup|stationery|fountain pens?|notebook setup", undefined, 1.3),
    ] },

  { key: "health", label: "Health & wellness", topics: /health/i,
    words: W("health|healthy|wellness|doctor|sleep|nutrition|diet|mental health|body|medicine"),
    subs: [
      S("nutrition", "Nutrition & diet", "nutrition|diet|calories|protein|intermittent fasting|fasting|keto|weight loss diet|healthy eating|nutritionist|dietitian"),
      S("medical", "Doctors & medical explainers", "doctor (?:explains|reacts)|medical (?:advice|facts)|symptoms|surgeon|nurse|physician|pharmacist|health tips"),
      S("mental_health", "Mental health", "mental health|anxiety|depression|therapy|therapist|stress|burnout|overthinking|adhd|ocd"),
      S("sleep", "Sleep", "sleep (?:better|routine|tips|science)|insomnia|sleep hygiene|mattress review"),
      S("natural_health", "Natural & prophetic remedies", "natural remed\\w+|herbal|black seed|hijama|cupping|honey (?:benefits|cure)|sunnah (?:food|remedies)|tibb|prophetic medicine"),
      S("dental", "Dental & eye care", "dentist|teeth|dental|braces|invisalign|eye (?:health|care)|glasses|contact lenses"),
      S("posture", "Posture & pain relief", "posture|back pain|neck pain|physio\\w*|chiropract\\w*|stretching for|mobility for"),
    ] },

  { key: "lifestyle", label: "Lifestyle & vlogs", topics: /lifestyle_\(sociology\)/i,
    words: W("vlog|day in my life|routine|morning routine|weekly vlog|life update|apartment|moving|my life|week in"),
    subs: [
      S("daily_vlogs", "Daily vlogs", "vlog|day in (?:my|the) life|daily vlog|weekly vlog|week in my life|spend the day|24 hours with", undefined, 1.1),
      S("routines", "Routines", "morning routine|night routine|evening routine|productive routine|5 ?am routine|sunday reset", undefined, 1.3),
      S("student_life", "Student life", "student life|college life|uni(?:versity)? life|dorm|campus|first year at|freshman", undefined, 1.3),
      S("moving_home", "Moving & home tours", "moving (?:in|out|vlog|day)|new (?:apartment|house|home)|apartment tour|house tour|empty apartment", undefined, 1.3),
      S("luxury_life", "Luxury lifestyle", "luxury lifestyle|millionaire|billionaire|mansion|rich lifestyle|day with a millionaire|supercar collection", undefined, 1.3),
      S("couple", "Married couple vlogs", "married couple|husband and wife|my wife|my husband|couple vlog|newlyweds", undefined, 1.2),
    ] },

  { key: "entertainment", label: "Comedy & entertainment", topics: /humour|entertainment|television_program|film/i,
    words: W("comedy|funny|sketch|prank|reaction|reacting|challenge|meme|skit|storytime|podcast"),
    subs: [
      S("sketches", "Sketch comedy", "sketch|skit|parody|comedy short|if .{1,20} (?:were|was) a person", undefined, 1.2),
      S("reactions", "Reactions", "reacts?|reaction|reacting to|first time (?:watching|hearing|seeing)", undefined, 1.2),
      S("challenges", "Challenges & stunts", "challenge|24 hours|last to leave|\\$\\d[\\d,]* (?:vs|challenge)|survive \\d+ days in|i spent \\d+|stunts?", undefined, 1.2),
      S("pranks", "Pranks", "pranks?|pranked|trolling|hidden camera", undefined, 1.3),
      S("commentary", "Commentary & internet culture", "commentary|drama|exposed|controversy|cancel(?:led)?|internet (?:culture|history)|what happened to|the downfall of", undefined, 1.2),
      S("podcasts", "Podcasts & interviews", "podcast|episode|ep\\.? ?\\d+|interview|sit down with|full episode|the .{1,20} show", undefined, 1.2),
      S("movies_tv", "Movies & TV", "movie review|film review|tv shows?|series review|trailer breakdown|ending explained|marvel|dc movie|netflix (?:series|show)|box office|easter eggs", undefined, 1.2),
      S("anime", "Anime & manga", "anime|manga|one piece|naruto|jujutsu kaisen|demon slayer|attack on titan|dragon ball|my hero academia|isekai|webtoon", undefined, 1.4),
      S("storytime", "Storytime", "storytime|story time|let me tell you|my worst|i got scammed|the time i", undefined, 1.3),
      S("street_interviews", "Street interviews & social experiments", "street interviews?|asking (?:strangers|people)|social experiment|man on the street|guess the|rating strangers", undefined, 1.3),
    ] },

  { key: "news", label: "News & commentary", topics: /politics|society|military/i,
    words: W("news|commentary|politics|opinion|debate|update|breaking|report|world"),
    subs: [
      S("world_news", "World news", "world news|breaking news|news update|today'?s news|headlines|global news|news explained", undefined, 1.2),
      S("geopolitics", "Geopolitics & conflicts", "geopolitic\\w*|war in|conflict|military|ukraine|russia|china (?:vs|and)|middle east|gaza|palestin\\w*|israel|nato|defen[cs]e analysis", undefined, 1.3),
      S("politics", "Politics", "politics|political|elections?|government|parliament|congress|president|prime minister|debate", undefined, 1.2),
      S("business_news", "Business & markets news", "business news|markets? (?:update|today)|earnings|stock market news|economy news|layoffs", undefined, 1.2),
      S("muslim_news", "Muslim world news", "muslim world|ummah news|islamic world|news from (?:gaza|syria|sudan|yemen|kashmir)", undefined, 1.4),
    ] },

  { key: "hobbies", label: "Hobbies & collecting",
    words: W("hobby|hobbies|collection|collector|collecting|models?|build|kit|miniatures?"),
    subs: [
      S("lego", "LEGO & building sets", "lego|lego (?:set|build|review|technic|star wars|city)|moc|brick build\\w*|building blocks|mega bloks|cada", undefined, 1.4),
      S("scale_models", "Scale models & kits", "scale models?|model kits?|gunpla|gundam|plastic models?|warhammer|miniature painting|diorama|airbrush\\w*|1:\\d+ scale|model trains?|model railroad", undefined, 1.4),
      S("rc", "RC cars, planes & drones", "rc (?:cars?|planes?|trucks?|boats?|crawlers?)|remote control|traxxas|arrma|rc crawl\\w*|rc drift", undefined, 1.4),
      S("aviation", "Aviation & planes", "aviation|airplanes?|aircraft|plane spotting|pilots?|cockpit|boeing|airbus|air traffic control|atc|fighter jets?", undefined, 1.3),
      S("trains", "Trains & transport", "trains?|railways?|subway|metro|bullet train|sleeper train|high[- ]speed rail|trams?", undefined, 1.3),
      S("collecting", "Collecting", "collection|collector|collecting|coins?|numismatic\\w*|stamps|rare finds?|antiques?|vintage finds?", undefined, 1.2),
      S("cubing", "Puzzles & speedcubing", "rubik'?s|speedcub\\w+|puzzles?|jigsaw|escape room|brain teasers?|riddles?", undefined, 1.3),
      S("pens_edc", "Pens & stationery", "fountain pens?|pens?|stationery|notebooks? review|ink review|pen collection", undefined, 1.3),
      S("flashlights", "Flashlights & gear", "flashlights?|torches?|lumens?|edc gear|olight|nitecore|fenix", undefined, 1.3),
    ] },

  { key: "kids", label: "Kids", topics: /children|kids/i,
    words: W("kids|for kids|children|toddlers?|preschool|cartoon"),
    subs: [
      S("kids_learning", "Learning videos for kids", "learning (?:colors|numbers|shapes|abc|letters)|educational (?:video|cartoon)s? for (?:kids|toddlers)|phonics|counting"),
      S("kids_toys", "Toy play & unboxing", "toy (?:review|unboxing|play)|playing with toys|surprise eggs|pretend play|playset"),
      S("kids_stories", "Stories & cartoons", "bedtime stories|stories for kids|kids stories|cartoons? for kids|animated stories"),
      S("kids_crafts", "Kids' crafts & activities", "kids crafts?|crafts for kids|kids activities|science experiments for kids|easy crafts"),
    ] },
];

// Halal filter (owner's rule): never a niche, but said plainly when it is most of a channel.
const AVOID: { label: string; words: RegExp }[] = [
  { label: "Music", words: W("official (?:music )?video|music video|lyrics?|lyric video|songs?|remix|instrumental|guitar (?:cover|lesson|solo|tutorial)|piano (?:cover|tutorial)|drum (?:cover|solo)|cover song|song cover|singing|rapper|music production|fl studio|ableton|mixing and mastering|karaoke|live performance|full album|new album|\\(audio\\)|type beat") },
  { label: "Gym & bodybuilding", words: W("gym|workouts?|bodybuilding|bodybuilder|physique|bulking|cutting phase|hypertrophy|leg day|chest day|push pull legs|powerlifting|deadlifts?|bench press|squats?|pre-?workout|natty|steroids?|calisthenics|home workout|abs workout|full body workout|hiit|crossfit") },
];

export type NicheMix = { label: string; niche: string; share: number };
export type NicheRead = { niche: string; subNiche: string; mix: NicheMix[]; avoid: string; focus: "one" | "group" | "pair" | "broad" | "" };

const NICHE_BY = new Map(NICHES.map((n) => [n.key, n]));
const SUB_BY = new Map<string, { niche: Niche; sub: Sub }>(NICHES.flatMap((n) => n.subs.map((s) => [`${n.key}.${s.key}`, { niche: n, sub: s }] as [string, { niche: Niche; sub: Sub }])));
export const nicheLabels = () => NICHES.map((n) => n.label);
export const subLabelsOf = (nicheLabel: string) => NICHES.find((n) => n.label.toLowerCase() === nicheLabel.toLowerCase())?.subs.map((s) => s.label) || [];

/** The sub-niches one video belongs to (its strongest matches; a title outweighs its tags). */
export function classifyVideo(title: string, tags: string[] = []): { niche: string; sub: string }[] {
  const t = String(title || "").toLowerCase();
  const g = tags.slice(0, 40).join(" · ").toLowerCase();
  let best = 0;
  let hits: { niche: string; sub: string; s: number }[] = [];
  for (const n of NICHES) for (const s of n.subs) {
    const strength = (s.words.test(t) ? 2 : s.words.test(g) ? 0.75 : 0) * (s.prio || 1);
    if (!strength) continue;
    if (strength > best + 1e-9) { best = strength; hits = [{ niche: n.key, sub: s.key, s: strength }]; }
    else if (Math.abs(strength - best) < 1e-9) hits.push({ niche: n.key, sub: s.key, s: strength });
  }
  if (hits.length) return hits.slice(0, 3).map(({ niche, sub }) => ({ niche, sub }));
  // No sub fits: the niche's own broad words, title only.
  for (const n of NICHES) if (n.words.test(t)) return [{ niche: n.key, sub: "" }];
  return [];
}

/**
 * A channel's niche and sub-niche from its own videos (newest first), its YouTube topic categories and its
 * description. Empty when nothing is clear; `avoid` names music / gym content that is most of the channel.
 */
export function readNiche(input: { videos: { title: string; tags?: string[] }[]; topics?: string[]; description?: string }): NicheRead {
  const vids = input.videos.slice(0, 50);
  const topics = (input.topics || []).map((x) => decodeURIComponent(x.split("/wiki/")[1] || x).toLowerCase());
  const desc = String(input.description || "").toLowerCase();
  // Halal filter first.
  let avoid = "";
  if (vids.length >= 4) for (const a of AVOID) {
    const n = vids.filter((v) => a.words.test(String(v.title || "").toLowerCase())).length;
    if (n / vids.length >= 0.4) { avoid = a.label; break; }
  }
  const nicheW = new Map<string, number>(), vidW = new Map<string, number>(), subW = new Map<string, number>();
  let classified = 0;
  for (const v of vids) {
    const hits = classifyVideo(v.title, v.tags || []);
    if (!hits.length) continue;
    classified++;
    const w = 1 / hits.length;
    for (const h of hits) {
      nicheW.set(h.niche, (nicheW.get(h.niche) || 0) + w);
      vidW.set(h.niche, (vidW.get(h.niche) || 0) + w);
      if (h.sub) subW.set(`${h.niche}.${h.sub}`, (subW.get(`${h.niche}.${h.sub}`) || 0) + w);
    }
  }
  // Channel-level hints: YouTube's own topic categories and the description (a little each).
  for (const n of NICHES) {
    let extra = 0;
    if (n.topics && topics.some((t) => n.topics!.test(t))) extra += Math.max(0.6, classified * 0.08);
    if (desc && n.words.test(desc)) extra += Math.max(0.4, classified * 0.05);
    if (extra) nicheW.set(n.key, (nicheW.get(n.key) || 0) + extra);
  }
  const total = [...nicheW.values()].reduce((a, b) => a + b, 0);
  const ranked = [...nicheW.entries()].sort((a, b) => b[1] - a[1]);
  const mixOut = (): NicheMix[] => {
    const all = classified || 1;
    return [...subW.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, w]) => { const x = SUB_BY.get(k)!; return { label: x.sub.label, niche: x.niche.label, share: Math.round((w / all) * 100) / 100 }; });
  };
  const empty: NicheRead = { niche: "", subNiche: "", mix: mixOut(), avoid, focus: "" };
  if (avoid || !ranked.length) return empty;
  const [topKey, topW] = ranked[0];
  // Enough evidence: a few videos of it, or (no titles to go on) the channel's own topics + description.
  const enough = classified >= 3 ? topW / total >= 0.25 && topW >= 2 : topW >= 1;
  if (!enough) return empty;
  const niche = NICHE_BY.get(topKey)!;
  const inNiche = [...subW.entries()].filter(([k]) => k.startsWith(`${topKey}.`)).map(([k, w]) => ({ sub: SUB_BY.get(k)!.sub, w })).sort((a, b) => b.w - a.w);
  // Sub shares are over this niche's own videos (a video with only the niche's broad words counts too).
  const base = Math.max(1, vidW.get(topKey) || 0, inNiche.reduce((s, x) => s + x.w, 0));
  let subNiche = "", focus: NicheRead["focus"] = "broad";
  const top = inNiche[0], second = inNiche[1];
  if (top && top.w >= 2 && top.w / base >= 0.55) { subNiche = top.sub.label; focus = "one"; }
  else if (top) {
    const groups = new Map<string, number>();
    for (const x of inNiche) if (x.sub.group) groups.set(x.sub.group, (groups.get(x.sub.group) || 0) + x.w);
    const g = [...groups.entries()].sort((a, b) => b[1] - a[1])[0];
    if (g && g[1] >= 2 && g[1] / base >= 0.65 && niche.groups?.[g[0]]) { subNiche = niche.groups[g[0]]; focus = "group"; }
    else if (second && top.w + second.w >= 2 && (top.w + second.w) / base >= 0.7 && second.w / base >= 0.2) { subNiche = `${top.sub.label} & ${second.sub.label}`; focus = "pair"; }
  }
  return { niche: niche.label, subNiche, mix: mixOut(), avoid, focus };
}

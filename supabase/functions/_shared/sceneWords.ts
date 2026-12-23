// R-KID-01: the only words that may describe a scene to the picture maker. A name is not a word
// on this list, so nothing here has to recognise one. Every form is written out: no word is built
// by rule. A word that is also a first name stays off unless a picture really needs it; the ones
// kept are listed in the guard. Guard: src/test/guards/scene-words.test.ts.

const GROUPS = [
  // Joining words and numbers
  `
a above across after against ahead all along also among an and another apart are around as at atop away back be
been before behind being below beneath beside between both bottom but by can carefully center centre close
closely corner do does doing down dozen during each eagerly edge eight end every everyone few first five for
four from front gently had half happily has have having he her here herself him himself his hundred if in
indoors inside into is it its itself just last like many middle more most my near nearby next nine no not now of
off on one only onto or other our out outdoors outside over overhead past proudly quickly quietly same second
seven several she side six slowly so softly some someone something still ten than that the their them themselves
then there these they third this those three through tightly to together too top toward towards twelve twenty
two under underneath up upon very we when where which while who whole with within without your
  `,
  // Colours and looks
  `
autumn summer baby bare beautiful big bigger younger older smaller taller longer black blue bright broken brown built bumpy busy calm cardboard carved checkered clean
clear closed cloth cloudy cold colorful colourful cool cosy covered cozy crooked crowded crunchy curious curly
cute dark decorated deep delicious dirty dotted dry empty fallen fast feathery filled flat fluffy foggy folded
fresh friendly frozen full funny furry fuzzy gentle giant glass gold golden grassy gray green grey happy hard
heavy hidden high hollow homemade hot huge icy juicy knitted large leafy light lined lit little long low made
magic magical melted messy metal mossy muddy narrow neat new nice old open orange outstretched packed painted
pale paper parked patterned piled pink planted plastic plump pointed pointy pretty purple quiet rainbow rainy
raised red ripe rough round sad scaly scattered shallow shaped sharp shiny short silly silver sleeping sleepy
slow small smooth snowy soft spiky spotted square stacked steep sticky stone stormy straight striped sunny
surprised surrounded sweet tall tasty thick thin tidy tied tiny toy turquoise warm wet white wide wild windy
wooden woolen woollen wrapped yellow young
  `,
  // Things, animals, people by role, places, weather, food
  `
acorn acorns afternoon afternoons air airplane airplanes airport airports airs alley alleys alligator alligators
anchor anchors animal animals ant antler antlers ants ape apes apple apples apron aprons aquarium aquariums arm
arms artist artists astronaut astronauts attic attics aunt aunts babies backpack backpacks backyard backyards
badger badgers bag bags bakeries bakery ball balloon balloons balls banana bananas barn barns basement basements
basket baskets bat bathroom bathrooms bathtub bathtubs bats beach beaches beak beaks bean beans bear bears
beaver beavers bed bedroom bedrooms beds bee bees beetle beetles bell bells bench benches berries berry bicycle
bicycles bike bikes bird birds birthday birthdays biscuit biscuits blanket blankets block blocks blueberries
blueberry board boards boat boats bodies body book books bookshelf bookshelfs boot booth booths boots bottle
bottles boulder boulders bowl bowls box boxes boy boys branch branches bread breads breakfast breakfasts breeze
breezes bridge bridges broom brooms brother brothers brush brushes bubble bubbles bucket buckets bug bugs
builder builders bunch bunches bunnies bunny burrow burrows bus buses bush bushes butter butterflies butterfly
butters button buttons cabbage cabbages cabin cabins cafe cafes cake cakes calf calves camera cameras candle
candles canoe canoes cans cap caps car card cards carpet carpets carrot carrots cars cart carts castle castles
cat caterpillar caterpillars cats cave caves ceiling ceilings chair chairs cheek cheeks cheese cheeses cheetah
cheetahs chef chefs chest chests chicken chickens child children chimney chimneys chipmunk chipmunks church
churches circle circles circus circuses cities city class classes classroom classrooms claw claws clock clocks
closet closets clothes clotheses cloud clouds coast coasts coat coats cocoa cocoas coin coins comb combs compass
compasses computer computers cookie cookies coop coops corn corns costume costumes cottage cottages couch
couches counter counters courtyard courtyards cousin cousins cow cows crab crabs crayon crayons cream creams
creature creatures creek creeks crib cribs crocodile crocodiles crow crowd crowds crown crowns crows crumb
crumbs cub cubs cup cupboard cupboards cupcake cupcakes cups curtain curtains cushion cushions dad dads dancer
dancers day days deer den dens desert deserts desk desks dice dinner dinners dinosaur dinosaurs dirt dirts
distance distances dock docks doctor doctors dog dogs doll dolls dolphin dolphins door doors doorway doorways
dot dots dough doughs dragon dragonflies dragonfly dragons drawer drawers drawing drawings dress dresses driver
drivers drum drums duck duckling ducklings ducks dusk dusks eagle eagles ear ears egg eggs elephant elephants
engine engines envelope envelopes evening evenings eye eyes face faces fairies fairy families family farm farmer
farmers farms father fathers fawn fawns feast feasts feather feathers feet fence fences field fields fin finger
fingers fins fire firefighter firefighters fireflies firefly fireplace fireplaces fires fish fisherman
fishermans flag flags flame flames flamingo flamingos floor floors flour flours flower flowerpot flowerpots
flowers flute flutes fog fogs food foods foot footprint footprints footstep footsteps forest forests fork forks
fountain fountains fox foxes frame frames fridge fridges friend friends frog frogs frost frosts fruit fruits fur
furs game games garage garages garden gardener gardeners gardens gate gates geese gentleman gentlemans gift
gifts giraffe giraffes girl girls glasses glitter glitters glove gloves goat goats goose gorilla gorillas
grandchildren grandfather grandfathers grandma grandmas grandmother grandmothers grandpa grandparent
grandparents grandpas grape grapes grass grasses grasshopper grasshoppers greenhouse greenhouses ground grounds
group groups guitar guitars hair hairs hall halls hallway hallways halves hammer hammers hamster hamsters hand
handle handles hands harbor harbors harbour harbours hare hares hat hats head heads heart hearts hedgehog
hedgehogs helicopter helicopters helmet helmets hen hens hill hills hive hives holiday holidays home homes hoof
hook hooks hooves horn horns horse horses hospital hospitals house houses ice ices insect insects island islands
item items jacket jackets jar jars jellyfish jellyfishes juice juices jungle jungles kangaroo kangaroos kayak
kayaks kennel kennels kettle kettles key keys kid kids king kings kitchen kitchens kite kites kitten kittens
knee knees knight knights koala koalas ladder ladders ladies lady ladybird ladybirds ladybug ladybugs lake lakes
lamb lambs lamp lamps land lands lantern lanterns lap laps leaf leaves leg legs lemon lemons leopard leopards
letter letters lettuce lettuces librarian librarians libraries library lid lids lighthouse lighthouses lightning
lightnings lights lime limes line lines lion lions lizard lizards loaf loaves lobster lobsters lock locks log
logs lot lots lunch lunches magnet magnets man mane manes map maps market markets mask masks meadow meadows meal
meals melon melons men mice midnight midnights milk milks mill mills mirror mirrors mist mists mitten mittens
mole moles mom moms monkey monkeys monster monsters moon moons moose mooses mop mops morning mornings moss
mosses mother mothers mountain mountains mouse mouth mouths mud muds muffin muffins mug mugs mum mums museum
museums mushroom mushrooms music musics napkin napkins neck necks neighbor neighbors neighbour neighbours nest
nests net nets night nights noodle noodles noon noons nose noses nurse nurses nut nuts ocean oceans octopus
octopuses officer officers onion onions orchard orchards otter otters oven ovens owl owls pail pails paint
paintbrush paintbrushes painter painters painting paintings paints pair pairs pajama pajamas pan pancake
pancakes panda pandas pans pant pants papers parent parents park parks parrot parrots parties party pasta pastas
patch patches path paths pavement pavements paw paws pea peach peaches peacock peacocks pear pears peas pebble
pebbles pen pencil pencils penguin penguins pens people person persons pet petal petals pets phone phones photo
photos piano pianos picnic picnics picture pictures pie piece pieces pier piers pies pig pigeon pigeons piglet
piglets pigs pile piles pillow pillows pilot pilots pirate pirates pizza pizzas place places plane planes planet
planets plant plants plate plates playground playgrounds plum plums pole poles pond ponds ponies pony porch
porches porcupine porcupines post posts pot potato potatos pots present presents prince princes princess
princesses puddle puddles pumpkin pumpkins puppet puppets puppies puppy puzzle puzzles pyjama pyjamas queen
queens rabbit rabbits raccoon raccoons radio radios raft rafts rain rainbows raindrop raindrops rains rake rakes
rat rats restaurant restaurants ribbon ribbons rice rices river rivers road roads robot robots rock rocket
rockets rocks rods roof roofs rooftop rooftops room rooms rooster roosters root roots rope ropes row rows
rug rugs sail sailor sailors sails salad salads sand sandbox sandboxes sandcastle sandcastles sands sandwich
sandwiches scale scales scarecrow scarecrows scarf scarfs school schools scooter scooters screen screens
screwdriver screwdrivers sea seagull seagulls seahorse seahorses seal seals seas season seasons seat seats seed
seeds seesaw seesaws shadow shadows shape shapes shark sharks shed sheds sheep shelf shell shells shelves ship
ships shirt shirts shoe shoes shop shopkeeper shopkeepers shops shore shores shoulder shoulders shovel shovels
shrub shrubs sibling siblings sidewalk sidewalks sign signs singer singers sink sinks sister sisters skies skirt
skirts skunk skunks sky sled sleds slice slices slide slides smoke smokes snack snacks snail snails snake snakes
snout snouts snow snowflake snowflakes snowman snowmans snows soap soaps sock socks sofa sofas soil soils song
songs soup soups space spaces spade spades sparkle sparkles spider spiders sponge sponges spoon spoons spring
springs sprout sprouts squirrel squirrels stable stables stack stacks stadium stadiums stage stages stair
staircase staircases stairs stall stalls stand stands star starfish starfishes stars station stations statue
statues stem stems step steps stick sticks stones stool stools store stores storm storms stove stoves
strawberries strawberry stream streams street streets string strings stripe stripes student students sugar
sugars suitcase suitcases sun sunrise sunrises suns sunset sunsets swan swans sweater sweaters swing swings
table tables tadpole tadpoles tail tails tank tanks tea teacher teachers team teams teas teddies teddy teeth
telescope telescopes tent tents thing things thunder thunders ticket tickets tiger tigers time times toad toads
toast toasts toddler toddlers toe toes tomato tomatos tooth toothbrush toothbrushes tortoise tortoises towel
towels tower towers town towns toys track tracks tractor tractors trail trails train trains tray trays treasure
treasures treat treats tree trees triangle triangles trouser trousers truck trucks trunk trunks tunnel tunnels
turkey turkeys turtle turtles twig twigs umbrella umbrellas uncle uncles unicorn unicorns valley valleys vase
vases vegetable vegetables vendor vendors view views village villages vine vines violin violins waffle waffles
wagon wagons wall walls wand wands water waterfall waterfalls watermelon watermelons waters wave waves web webs
weed weeds well wells whale whales wheel wheels whisker whiskers wind windmill windmills window windows winds
wing wings winter winters wizard wizards wolf wolves woman women wood woods world worlds worm worms yard yards
zebra zebras zoo zoos
  `,
  // Actions
  `
arrange arranges arranging ask asking asks bake bakes baking bark barking barks begin beginning begins bend
bending bends bloom blooming blooms blow blowing blows bounce bounces bouncing brushing build building builds
burn burning burns buzz buzzing buzzs call calling calls care cares caring carries carry carrying catch catches
catching chases chasing cheer cheering cheers chew chewing chews chirp chirping chirps chop chopping chops clap
clapping claps cleaning cleans climb climbing climbs closes closing collect collecting collects color coloring
colors colour colouring colours combing come comes coming cook cooking cooks count counting counts cover
covering covers crash crashes crashing crawl crawling crawls creep creeping creeps cries cross crosses crossing
crouch crouches crouching cry crying cuddle cuddles cuddling curl curling curls cut cuts cutting dance dances
dancing decorate decorates decorating dig digging digs discover discovering discovers dive dives diving draw
draws dressing drift drifting drifts drink drinking drinks drip dripping drips drive drives driving drop droping
drops eat eating eats empties emptying enjoy enjoying enjoys enter entering enters explore explores exploring
fall falling falls feed feeding feeds fill filling fills find finding finds fishes fishing fix fixes fixing flap
flapping flaps flies float floating floats flow flowing flows flutter fluttering flutters fly flying fold
folding folds follow following follows freeze freezes freezing gallop galloping gallops gather gathering gathers
gaze gazes gazing giggle giggles giggling give gives giving glide glides gliding glow glowing glows go goes
going grin grinning grins grow growing grows hang hanging hangs hear hearing hears help helping helps hide hides
hiding hit hiting hits hold holding holds hop hopping hops huddle huddles huddling hug hugging hugs hum huming
hums hunt hunting hunts hurries hurry hurrying jump jumping jumps keep keeping keeps kick kicking kicks kiss
kisses kissing knead kneading kneads kneel kneeling kneels knit knits knitting knock knocking knocks laugh
laughing laughs lay laying lays lead leading leads lean leaning leans leap leaping leaps learn learning learns
leave leaving lick licking licks lie lies lift lifting lifts lighting listen listening listens load loading
loads look looking looks lying make makes making march marches marching measure measures measuring melt melting
melts meow meowing meows mix mixes mixing move moves moving nap napping naps nibble nibbles nibbling opening
opens pack packing packs pats patting peek peeking peeks peel peeling peels perch perches perching pick picking
picks piling placing planting play playing plays point pointing points pop popping pops pour pouring pours
practice practices practicing press presses pressing pull pulling pulls push pushes pushing put puts putting
race races racing reach reaches reaching read reading reads rest resting rests ride rides riding ripple ripples
rippling rise rises rising roar roaring roars roll rolling rolls rowing run running runs rush rushes rushing
sailing scoop scooping scoops search searches searching see seeing seek seeking seeks sees serve serves serving
set sets setting sew sewing sews shake shakes shaking share shares sharing shimmer shimmering shimmers shine
shines shining shout shouting shouts show showing shows sing singing sings sit sits sitting skate skates skating
ski skiing skipping skips skis sleep sleeps sliding smile smiles smiling sniff sniffing sniffs snuggle snuggles
snuggling soar soaring soars sort sorting sorts sparkling spin spinning spins splash splashes splashing sprawl
sprawling sprawls spread spreading spreads sprinkle sprinkles sprinkling sprouting squeeze squeezes squeezing
stacking standing stare stares staring start starting starts stir stirring stirs stop stopping stops stretch
stretches stretching surf surfing surfs surround surrounding surrounds sway swaying sways sweep sweeping sweeps
swim swimming swims swinging take takes taking talk talking talks tap tapping taps teach teaches teaching tell
telling tells throw throwing throws tie ties tiptoe tiptoes tiptoing toasting touch touches touching tries trot
troting trots try trying turn turning turns twinkle twinkles twinkling tying visit visiting visits wag wagging
wags wait waiting waits wake wakes waking walk walking walks wander wandering wanders wash washes washing watch
watches watching watering waving wear wearing wears whisper whispering whispers work working works wrap wraping
wraps write writes writing yawn yawning yawns
  `,
];

export const SCENE_WORDS: ReadonlySet<string> = new Set(GROUPS.join(' ').split(/\s+/).filter(Boolean));

/**
 * Where the scene holds something that is not on the list, counting its words from 1. Spaces and
 * plain punctuation separate words; every other character belongs to a word, so it is refused
 * unless the word is listed. A possessive "'s" is allowed on a listed word.
 */
export function refusedPositions(scene: string): number[] {
  return scene
    .split(/[\s,.;:!?-]+/)
    .filter(Boolean)
    .flatMap((word, i) => (SCENE_WORDS.has(word.replace(/['\u2019]s?$/, '')) ? [] : [i + 1]));
}

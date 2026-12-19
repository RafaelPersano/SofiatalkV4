export enum AgentStatus {
  IDLE = 'IDLE',
  CONNECTING = 'CONNECTING',
  PREPARING = 'PREPARING',
  LISTENING = 'LISTENING',
  THINKING = 'THINKING',
  SPEAKING = 'SPEAKING',
  ERROR = 'ERROR',
}

export enum Sentiment {
  NEUTRAL = 'NEUTRAL',
  HAPPY = 'HAPPY',
  SURPRISED = 'SURPRISED',
  DOUBTFUL = 'DOUBTFUL',
  ANGRY = 'ANGRY',
  SAD = 'SAD',
  FEARFUL = 'FEARFUL',
}

export interface TranscriptMessage {
  speaker: 'user' | 'model';
  text: string;
}

export type HairStyle =
  | 'default'
  | 'swept-back'
  | 'bob'
  | 'spiky'
  | 'ponytail'
  | 'bun'
  | 'loose'
  | 'bangs'
  | 'side-part'
  | 'wavy-loose'
  | 'wavy-full'
  | 'curly'
  | 'braids'
  | 'pixie'
  | 'long-straight'
  | 'half-up'
  | 'curtain-bangs'
  | 'side-swept'
  | 'layered-wisps'
  | 'fade-short'
  | 'undercut'
  | 'pompadour'
  | 'buzz-cut'
  | 'textured-crop'
  | 'slick-back-man'
  | 'curly-fade'
  | 'military-cut'
  | 'high-fade'
  | 'soft-mohawk'
  | 'wolf-cut'
  | 'gel-slick-back';

export type FaceShape =
  | 'delicate-oval'
  | 'soft-v'
  | 'pear'
  | 'oval'
  | 'heart'
  | 'round'
  | 'diamond'
  | 'square';

export type EyeShape = 'round' | 'almond' | 'narrow' | 'cat' | 'wide' | 'hooded';
export type EyebrowShape = 'arched' | 'straight' | 'rounded' | 'thick' | 'bold-male' | 'soft-angled' | 'thin';

export type NoseShape =
  | 'delicate'
  | 'button'
  | 'upturned'
  | 'straight'
  | 'greek'
  | 'italian'
  | 'german'
  | 'latin'
  | 'latin-american'
  | 'afro'
  | 'wide'
  | 'broad-flared'
  | 'nubian'
  | 'wide-flat'
  | 'aquiline'
  | 'defined';

export type EarShape = 'natural' | 'round' | 'slightly-pointed' | 'pointed';
export type EarSize = 'small' | 'medium' | 'large';
export type EarringStyle =
  | 'none'
  | 'stud-gold'
  | 'stud-silver'
  | 'pearl'
  | 'small-hoop'
  | 'large-hoop'
  | 'drop-crystal'
  | 'ear-cuff'
  | 'cross-stud';

export type MouthShape =
  | 'neutral'
  | 'smile'
  | 'wide-smile'
  | 'full'
  | 'cupid'
  | 'heart'
  | 'petite'
  | 'soft-pout'
  | 'thin';

export type EyelashStyle = 'none' | 'natural' | 'long' | 'voluminous';
export type FacialHairStyle =
  | 'none'
  | 'light-stubble'
  | 'unshaven'
  | 'stubble'
  | 'short-boxed'
  | 'boxed-beard'
  | 'goatee'
  | 'van-dyke'
  | 'anchor'
  | 'mustache'
  | 'chin-strap'
  | 'beard'
  | 'lumberjack';
export type GlabellaCreaseStyle = 'none' | 'single' | 'double' | 'deep';
export type LightDirection = 'left' | 'right' | 'top' | 'bottom';
export type SkinTexture = 'smooth' | 'natural' | 'freckles' | 'dewy' | 'matte' | 'textured';
export type BeautyMarkStyle =
  | 'none'
  | 'madonna-right'
  | 'madonna-left'
  | 'cindy-lip'
  | 'under-eye'
  | 'cheek-lip'
  | 'nose-bridge'
  | 'chin-cheek'
  | 'dimples'
  | 'scattered'
  | 'eyebrow-scar';
export type Voice = 'Zephyr' | 'Puck' | 'Charon' | 'Kore' | 'Fenrir';

export type ClothingStyle =
  | 'tshirt'
  | 'vneck'
  | 'plunge-blouse'
  | 'sweetheart-top'
  | 'tank-top'
  | 'off-shoulder'
  | 'sport-top'
  | 'sport-tee'
  | 'track-jacket'
  | 'floral-dress'
  | 'dark-goth-dress'
  | 'punk-newwave-dress'
  | 'polo'
  | 'dress-shirt'
  | 'blazer'
  | 'suit-tie'
  | 'hoodie'
  | 'turtleneck'
  | 'jacket'
  | 'cardigan';

export type BottomStyle =
  | 'auto'
  | 'legging'
  | 'sport-shorts'
  | 'jeans'
  | 'tailored';

export type FootwearStyle =
  | 'auto'
  | 'sneakers'
  | 'boots'
  | 'classic'
  | 'barefoot';

export type ClothingPattern =
  | 'solid'
  | 'stripes-h'
  | 'stripes-v'
  | 'plaid'
  | 'dots'
  | 'knit'
  | 'floral'
  | 'floral-dark'
  | 'lace-goth'
  | 'punk-tartan';

export type BodyType =
  | 'sculptural'
  | 'curvy'
  | 'slim'
  | 'athletic'
  | 'balanced'
  | 'muscular'
  | 'broad';

export type BodyPose =
  | 'relaxed'
  | 'three-quarter-left'
  | 'three-quarter-right'
  | 'contrapposto'
  | 'hand-on-hip'
  | 'hand-on-hip-left'
  | 'both-hands-hips'
  | 'hands-clasped'
  | 'crossed-arms'
  | 'hands-on-thighs'
  | 'hand-on-thigh-right'
  | 'hand-on-thigh-left'
  | 'hip-and-thigh'
  | 'hands-in-pockets'
  | 'hand-in-pocket-right'
  | 'hand-in-pocket-left';

export type LegPose =
  | 'natural'
  | 'relaxed-open'
  | 'contrapposto'
  | 'crossed-ankle'
  | 'wide-stance'
  | 'step-forward'
  | 'heel-pop'
  | 'weight-left'
  | 'weight-right'
  | 'weight-shift-auto';

export type PersonalityMode = 'playful' | 'balanced' | 'serious';

export type ClothingAccessory =
  | 'none'
  | 'necklace-gold'
  | 'necklace-silver'
  | 'necklace-pearl'
  | 'choker'
  | 'scarf';

export interface AvatarConfig {
  gender: 'male' | 'female';
  voice: Voice;
  skinColor: string;
  hairColor: string;
  irisColor: string;
  shirtColor: string;
  shirtSecondaryColor?: string;
  pantsColor?: string;
  bodyType?: BodyType;
  /** Bust fullness (female) or chest/pectoral fullness (male): -0.5 to 1 */
  bustSize?: number;
  /** Horizontal separation between breasts (female): -0.3 (closer) to 1.0 (separated) */
  bustSeparation?: number;
  /** Shoulder width adjustment: -0.4 to 1.0 */
  shoulderWidth?: number;
  /** Biceps & forearm muscularity boost: 0 (natural) to 1.4 (muito musculoso) */
  armMuscularity?: number;
  /** Trapezius & upper-shoulder neck muscularity boost: 0 (natural) to 1.4 (muito musculoso) */
  trapeziusSize?: number;
  /** Body posture / stance */
  bodyPose?: BodyPose;
  /** Standing leg pose with feet grounded on floor */
  legPose?: LegPose;
  /** Base torso rotation angle in degrees (-28 to +28); 0 = neutral harmonic follow */
  bodyRotation?: number;
  /** Independent hip yaw rotation angle in degrees (-45 to +45); 0 = natural autonomous hip turns */
  hipRotation?: number;
  clothingStyle?: ClothingStyle;
  bottomStyle?: BottomStyle;
  footwearStyle?: FootwearStyle;
  clothingPattern?: ClothingPattern;
  clothingAccessory?: ClothingAccessory;
  lipColor: string;
  hairStyle: HairStyle;
  faceShape: FaceShape;
  eyeShape: EyeShape;
  eyebrowShape: EyebrowShape;
  noseShape?: NoseShape;
  earShape?: EarShape;
  earSize?: EarSize;
  /** Ear flare/protrusion angle: -1 (colada na cabeça) to 0 (natural) to +1 (aberta/saliente) */
  earAngle?: number;
  /** Earring / ear jewelry style */
  earringStyle?: EarringStyle;
  /** Sculpted jawline / gonial angle sharpness: 0 (suave) to 1.4 (maxilar ultra marcado masculino) */
  jawDefinition?: number;
  mouthShape: MouthShape;
  facialHairStyle: FacialHairStyle;
  hasEyelashes: boolean;
  eyelashStyle?: EyelashStyle;
  neckShadowOpacity: number;
  faceShadingIntensity?: number;
  /** Full-body directional shadow intensity (0..1) */
  bodyShadowIntensity?: number;
  /** Interactive light bulb horizontal position (-1 left .. +1 right) */
  lightBulbX?: number;
  /** Interactive light bulb vertical position (-1 top .. +1 bottom) */
  lightBulbY?: number;
  /** Light bulb brightness / power (0..1) */
  lightIntensity?: number;
  expressionLinesIntensity?: number;
  eyeLinesIntensity?: number;
  mouthLinesIntensity?: number;
  glabellaCreaseStyle?: GlabellaCreaseStyle;
  foreheadLinesIntensity?: number;
  lightDirection?: LightDirection;
  cheekboneFullness?: number;
  chinSize?: number;
  mouthSize?: number;
  lipFullness?: number;
  nostrilWidth?: number;
  /** Horizontal eye separation: -1 (olhos mais próximos) to 0 (padrão) to +1 (olhos mais afastados) */
  eyeSpacing?: number;
  /** Lower-eyelid eye bags / bolsas nos olhos: 0 (nenhuma) to 1 (marcadas) */
  eyeBagsIntensity?: number;
  /** Under-eye dark circles / olheiras: 0 (nenhuma) to 1 (marcadas) */
  darkCirclesIntensity?: number;
  /** Deep-set orbital socket hollow / olhos fundos: 0 (natural) to 1 (profundos) */
  deepSetEyesIntensity?: number;
  microExpressionsEnabled?: boolean;
  microExpressionsIntensity?: number;
  handGesturesEnabled?: boolean;
  handGesturesIntensity?: number;
  /** Predominant emotional state: 0 = Sério, 0.5 = Equilibrado, 1 = Muito Brincalhão */
  emotionalTone?: number;
  /** High-level personality trait shaping body mannerisms, knee/foot motion, hip turns & gesticulation */
  personalityMode?: PersonalityMode;
  /** Context-triggered personality mini-dance intensity & frequency (0 = off .. 1 = max) */
  danceIntensity?: number;
  skinTexture?: SkinTexture;
  skinTextureIntensity?: number;
  beautyMarks?: BeautyMarkStyle;
  /** Central upper-incisor gap (diastema): 0 = touching, 1 = wide charming gap */
  toothGap?: number;
  /** Commercial/training niche modality controlling interactive props and sales/training behavior */
  modality?: AvatarModality;
  /** Business or brand name represented by this avatar */
  businessName?: string;
  /** Compressed raster PNG/JPEG/WEBP company logo displayed on the avatar's clothing */
  companyLogoDataUrl?: string;
  /** Short fallback brand text / monogram displayed on the clothing if no image logo is uploaded */
  companyLogoText?: string;
  /** Placement of the company logo on the avatar's chest */
  companyLogoPlacement?: CompanyLogoPlacement;
  /** Scale multiplier for the clothing logo (0.6..1.5, default 1) */
  companyLogoSize?: number;
}

export type AvatarModality =
  | 'general'
  | 'tech-training'
  | 'property-maintenance'
  | 'food-pizza'
  | 'food-burger'
  | 'food-sweets';

export type CompanyLogoPlacement = 'left-chest' | 'center-chest' | 'right-chest';

export interface CatalogItem {
  id: string;
  name: string;
  priceBrl: number;
  description: string;
  category?: string;
  imageUrl?: string;
}

export interface SavedAvatarModel {
  id: string;
  name: string;
  config: AvatarConfig;
  createdAt: number;
}

export interface SharedAvatarRecord {
  id: string;
  ownerId: string;
  ownerEmail: string;
  ownerName: string;
  name: string;
  businessName: string;
  modality: AvatarModality;
  whatsappNumber: string;
  welcomeMessage: string;
  catalogItems: CatalogItem[];
  avatarConfig: AvatarConfig;
  isPublic: boolean;
  shareViews: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClientLeadRecord {
  id: string;
  avatarId: string;
  avatarName: string;
  ownerId: string;
  modality: AvatarModality;
  clientName: string;
  clientContact: string;
  selectedItems: string[];
  summary: string;
  keyPoints: string[];
  clientIntent: string;
  estimatedTicket: string;
  transcriptPreview: string;
  status: 'new' | 'contacted' | 'closed';
  createdAt?: unknown;
}

export type AccountType = 'merchant' | 'customer';

export type OrderKanbanStatus =
  | 'new'
  | 'preparing'
  | 'ready'
  | 'delivering'
  | 'completed'
  | 'cancelled';

export type PaymentMethod =
  | 'pix'
  | 'credit_card'
  | 'debit_card'
  | 'cash'
  | 'transfer'
  | 'pending';

export interface OrderItem {
  name: string;
  quantity: number;
  unitPriceBrl: number;
  notes?: string;
  imageUrl?: string;
}

export interface OrderDraft {
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryDate?: string;
  deliveryWindow?: string;
  deliveryEstimate?: string;
  paymentMethod: PaymentMethod;
  paymentDetails?: string;
  items: OrderItem[];
  notes: string;
  totalBrl: number;
  updatedAtMs: number;
}

export interface OrderRecord {
  id: string;
  sequenceNumber: number;
  orderCode: string;
  merchantId: string;
  merchantName: string;
  avatarId: string;
  avatarName: string;
  businessName: string;
  modality: AvatarModality;
  customerId: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryDate?: string;
  deliveryWindow?: string;
  deliveryEstimate?: string;
  paymentMethod: PaymentMethod;
  paymentDetails: string;
  items: OrderItem[];
  totalBrl: number;
  notes: string;
  summary: string;
  kanbanStatus: OrderKanbanStatus;
  source: 'voice_live' | 'drawer_form';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StudySource {
  title: string;
  url: string;
}

export type StudyMaterialType = 'topic' | 'link' | 'file';

export interface StudyMaterial {
  id: string;
  type: StudyMaterialType;
  title: string;
  queryOrOrigin: string;
  summary: string;
  keyPoints: string[];
  quizQuestions: string[];
  contentForTutor: string;
  sources: StudySource[];
  active: boolean;
  createdAt: number;
}

export interface ApiUsageMetadata {
  promptTokens: number;
  outputTokens: number;
  audioTokens?: number;
  hostingRequests: number;
}
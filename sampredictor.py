import os
import cv2
import torch
import numpy as np
import matplotlib.pyplot as plt
from segment_anything import sam_model_registry, SamPredictor

# Path to image and model checkpoint
IMAGE_PATH = "D:\\Sagar\\Learn\\DL\\myenvs\\base2\\data\\store  1.jpg"
SAM_CHECKPOINT = "D:\\Sagar\\Learn\\DL\\myenvs\\base2\\segment-anything\\model\\sam_vit_h_4b8939.pth"
MODEL_TYPE = "vit_h"  # or vit_b / vit_l depending on checkpoint

# Create output directory if it doesn't exist
output_dir = "output"
os.makedirs(output_dir, exist_ok=True)

# Initialize variables
clicked_points = []
window_name = "Click to select floor space prompts. Press ESC to finish."

# Mouse callback function
def mouse_callback(event, x, y, flags, param):
    if event == cv2.EVENT_LBUTTONDOWN:
        clicked_points.append((x, y))
        print(f"Point selected: ({x}, {y})")

# Load image
image_bgr = cv2.imread(IMAGE_PATH)
image_rgb = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2RGB)

# Show image and collect clicks
cv2.namedWindow(window_name)
cv2.setMouseCallback(window_name, mouse_callback)

while True:
    temp_image = image_bgr.copy()
    for pt in clicked_points:
        cv2.circle(temp_image, pt, 5, (0, 255, 0), -1)
    cv2.imshow(window_name, temp_image)
    key = cv2.waitKey(1)
    if key == 27:  # ESC to break
        break

cv2.destroyAllWindows()

if not clicked_points:
    raise ValueError("No points were selected.")

# Convert points to numpy and set labels (1 = foreground)
input_points = np.array(clicked_points)
input_labels = np.ones(len(input_points))

# Load SAM model
device = "cuda" if torch.cuda.is_available() else "cpu"
sam = sam_model_registry[MODEL_TYPE](checkpoint=SAM_CHECKPOINT).to(device)
predictor = SamPredictor(sam)

# Set image and predict mask
predictor.set_image(image_rgb)
masks, scores, logits = predictor.predict(
    point_coords=input_points,
    point_labels=input_labels,
    multimask_output=True,
)

# Choose best mask
best_mask_idx = np.argmax(scores)
best_mask = masks[best_mask_idx]

# Overlay result
masked_image = image_rgb.copy()
masked_image[~best_mask] = [0, 0, 0]

# Display result
plt.figure(figsize=(10, 5))
plt.subplot(1, 2, 1)
plt.title("Original Image")
plt.imshow(image_rgb)
plt.axis("off")

plt.subplot(1, 2, 2)
plt.title("Segmented Floor Space")
plt.imshow(masked_image)
plt.axis("off")

plt.tight_layout()
# Create composite side-by-side image using matplotlib
fig, axs = plt.subplots(1, 2, figsize=(10, 5))

axs[0].imshow(image_rgb)
axs[0].set_title("Original Image")
axs[0].axis("off")

axs[1].imshow(masked_image)
axs[1].set_title("Segmented Floor Space")
axs[1].axis("off")

plt.tight_layout()

# Save the composite image
composite_output_path = os.path.join(output_dir, "composite_result.png")
fig.savefig(composite_output_path)
print(f"Composite image saved to: {composite_output_path}")

plt.show()

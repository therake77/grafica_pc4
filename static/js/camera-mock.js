export const mockWithVideo = (path) => {
  navigator.mediaDevices.getUserMedia = () => {
    return new Promise((resolve, reject) => {
      const video = document.createElement("video");

      video.oncanplay = () => {
	const startButton = document.createElement("button");
	startButton.innerHTML = "start";
	startButton.style.position = 'fixed';
	startButton.style.zIndex = 10000;
	document.body.appendChild(startButton);

	startButton.addEventListener('click', () => {
	  const stream = video.captureStream();
	  video.play();
	  document.body.removeChild(startButton);
	  resolve(stream);
	});
      };
      video.setAttribute('loop', '');
      video.setAttribute("src", path);
    });
  };
}

export const mockWithImage = (path, initialScale = 1) => {
  let scale = initialScale;
  let canvas = null;
  let context = null;
  let image = null;

  const draw = () => {
    if (!canvas || !context || !image) return;
    const drawW = canvas.width * scale;
    const drawH = canvas.height * scale;
    context.fillStyle = '#777';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      image,
      (canvas.width - drawW) / 2,
      (canvas.height - drawH) / 2,
      drawW,
      drawH,
    );
  };

  navigator.mediaDevices.getUserMedia = () => {
    return new Promise((resolve, reject) => {
      canvas = document.createElement("canvas");
      context = canvas.getContext('2d');

      image = new Image();
      image.onload = () => {
        const maxSide = 1280;
        const ratio = Math.min(1, maxSide / Math.max(image.width, image.height));
        canvas.width = Math.round(image.width * ratio);
        canvas.height = Math.round(image.height * ratio);
        draw();
        resolve(canvas.captureStream(30));
      };
      image.onerror = () => reject(new Error(`mock image not found: ${path}`));
      image.src = path;
    });
  };

  return {
    getScale: () => scale,
    setScale: (nextScale) => {
      scale = nextScale;
      draw();
    },
  };
};

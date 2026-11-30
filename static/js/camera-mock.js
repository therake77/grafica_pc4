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

// scale = fraction of the fake camera frame the image fills (1 = whole frame, 0.4 = "standing back").
export const mockWithImage = (path, scale = 1) => {
  navigator.mediaDevices.getUserMedia = () => {
    return new Promise((resolve, reject) => {
      const canvas = document.createElement("canvas");
      const context = canvas.getContext('2d');

      const image = new Image();
      image.onload = () => {
	canvas.width = Math.round(image.width / scale);
	canvas.height = Math.round(image.height / scale);
	context.fillStyle = '#777';
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.drawImage(image, (canvas.width - image.width) / 2, (canvas.height - image.height) / 2);
	const stream = canvas.captureStream();
	resolve(stream);
      }
      image.onerror = () => reject(new Error(`mock image not found: ${path}`));
      image.src = path;
    });
  };
}

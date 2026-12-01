import { Mesh, PlaneGeometry, RepeatWrapping, ShaderMaterial, SRGBColorSpace, Vector3 } from 'three'

export function projectedPanorama(texture, { height, rotation = 0, floorCrop = 0 }) {
  texture.colorSpace = SRGBColorSpace
  texture.wrapS = RepeatWrapping
  const material = new ShaderMaterial({
    uniforms: {
      panorama: { value: texture },
      panoramaOrigin: { value: new Vector3(0, height, 0) },
      rotation: { value: rotation },
      floorCrop: { value: floorCrop },
      projectionInverse: { value: null },
      cameraWorld: { value: null },
    },
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 screenPosition;
      void main() {
        screenPosition = position.xy;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      #include <common>
      uniform sampler2D panorama;
      uniform vec3 panoramaOrigin;
      uniform float rotation;
      uniform float floorCrop;
      uniform mat4 projectionInverse;
      uniform mat4 cameraWorld;
      varying vec2 screenPosition;

      vec4 panoramaColor(vec3 direction) {
        vec2 uv = equirectUv(direction);
        uv.x += rotation / (2.0 * PI);
        uv.y = max(uv.y, floorCrop);
        return texture2D(panorama, uv);
      }

      void main() {
        vec4 nearPoint = projectionInverse * vec4(screenPosition, -1.0, 1.0);
        vec4 farPoint = projectionInverse * vec4(screenPosition, 1.0, 1.0);
        vec3 nearView = nearPoint.xyz / nearPoint.w;
        vec3 farView = farPoint.xyz / farPoint.w;
        vec3 ray = normalize(mat3(cameraWorld) * (farView - nearView));
        vec3 origin = (cameraWorld * vec4(nearView, 1.0)).xyz;
        vec4 color = panoramaColor(ray);

        // Reproject the foreground onto the floor and ease back to the photo in the distance.
        const float floorY = -0.012;
        if (ray.y < -0.001 && origin.y > floorY) {
          vec3 ground = origin + ray * ((floorY - origin.y) / ray.y);
          vec3 fromPhoto = ground - panoramaOrigin;
          float distanceOnFloor = length(fromPhoto.xz);
          float height = panoramaOrigin.y - floorY;
          float weight = 1.0 - smoothstep(1.5 * height, 5.0 * height, distanceOnFloor);
          if (weight > 0.0) color = mix(color, panoramaColor(normalize(fromPhoto)), weight);
        }

        gl_FragColor = color;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const backdrop = new Mesh(new PlaneGeometry(2, 2), material)
  backdrop.frustumCulled = false
  backdrop.renderOrder = -1
  backdrop.onBeforeRender = (_renderer, _scene, camera) => {
    material.uniforms.projectionInverse.value = camera.projectionMatrixInverse
    material.uniforms.cameraWorld.value = camera.matrixWorld
  }
  return backdrop
}

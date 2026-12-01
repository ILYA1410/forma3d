package com.foxrend.forma3d;

import android.opengl.GLES11Ext;
import android.opengl.GLES20;
import android.opengl.GLSurfaceView;
import android.util.Log;
import com.google.ar.core.Anchor;
import com.google.ar.core.Camera;
import com.google.ar.core.Coordinates2d;
import com.google.ar.core.Frame;
import com.google.ar.core.HitResult;
import com.google.ar.core.Plane;
import com.google.ar.core.Point;
import com.google.ar.core.Pose;
import com.google.ar.core.Session;
import com.google.ar.core.TrackingState;
import com.google.ar.core.exceptions.NotTrackingException;
import com.google.ar.core.exceptions.SessionPausedException;
import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.Arrays;

final class CameraRenderer implements GLSurfaceView.Renderer {
    private static final float[] CORNERS = {-1, -1, 1, -1, -1, 1, 1, 1};
    private static final String VERTEX = "attribute vec2 position; attribute vec2 uv; varying vec2 texCoord;"
        + "void main(){gl_Position=vec4(position,0.,1.);texCoord=uv;}";
    private static final String FRAGMENT = "#extension GL_OES_EGL_image_external : require\n"
        + "precision mediump float; varying vec2 texCoord; uniform samplerExternalOES image;"
        + "void main(){gl_FragColor=texture2D(image,texCoord);}";
    private final MainActivity owner;
    private final FloatBuffer corners = buffer(CORNERS.length);
    private final FloatBuffer uv = buffer(CORNERS.length);
    private final float[] textureCoordinates = new float[CORNERS.length];
    private final float[] pose = new float[16], projection = new float[16];
    private final float[] normal = new float[3];
    private Session session;
    private Anchor anchor;
    private int sessionId, anchorId;
    private int program, texture, positionAttribute, uvAttribute;
    private int width, height, rotation = -1;
    private long nextDelivery;
    private boolean initialGeometry;
    private boolean attachTexture;
    private boolean failed;

    CameraRenderer(MainActivity owner) {
        this.owner = owner;
        corners.put(CORNERS).position(0);
    }

    // Session changes are made while the GL thread is paused.
    void attach(Session next, int id) {
        if (anchor != null) { anchor.detach(); anchor = null; }
        session = next;
        sessionId = id;
        nextDelivery = 0;
        attachTexture = initialGeometry = true;
        failed = false;
        rotation = -1;
    }

    void createAnchor(int id, int key, float x, float y, float z) {
        if (session == null || sessionId != id) return;
        try {
            Anchor next = session.createAnchor(Pose.makeTranslation(x, y, z));
            if (anchor != null) anchor.detach();
            anchor = next;
            anchorId = key;
        } catch (NotTrackingException | SessionPausedException unavailable) {
            // The editor retains the last measured world-space position.
        }
    }

    void clearAnchor(int id, int key) {
        if (sessionId != id || anchor == null || anchorId != key) return;
        anchor.detach();
        anchor = null;
    }

    @Override public void onSurfaceCreated(GL10 gl, EGLConfig config) {
        GLES20.glClearColor(.05f, .06f, .07f, 1);
        int[] textures = new int[1];
        GLES20.glGenTextures(1, textures, 0);
        texture = textures[0];
        int target = GLES11Ext.GL_TEXTURE_EXTERNAL_OES;
        GLES20.glBindTexture(target, texture);
        GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
        attachTexture = initialGeometry = true;
        try {
            program = linkProgram();
            positionAttribute = GLES20.glGetAttribLocation(program, "position");
            uvAttribute = GLES20.glGetAttribLocation(program, "uv");
            GLES20.glUseProgram(program);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(program, "image"), 0);
        } catch (RuntimeException error) {
            Log.e("FormaAR", "Could not initialize camera background", error);
            program = 0;
        }
    }

    @Override public void onSurfaceChanged(GL10 gl, int w, int h) {
        width = w;
        height = h;
        initialGeometry = true;
        GLES20.glViewport(0, 0, w, h);
    }

    @Override public void onDrawFrame(GL10 gl) {
        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
        if (session == null || width <= 0 || height <= 0 || failed) return;
        try {
            if (program == 0) throw new IllegalStateException("Camera shader unavailable");
            if (attachTexture) { session.setCameraTextureName(texture); attachTexture = false; }
            int displayRotation = owner.displayRotation();
            if (initialGeometry || displayRotation != rotation) {
                rotation = displayRotation;
                session.setDisplayGeometry(rotation, width, height);
                initialGeometry = true;
            }
            Frame frame = session.update();
            if (initialGeometry || frame.hasDisplayGeometryChanged()) {
                frame.transformCoordinates2d(Coordinates2d.OPENGL_NORMALIZED_DEVICE_COORDINATES,
                    CORNERS, Coordinates2d.TEXTURE_NORMALIZED, textureCoordinates);
                uv.position(0);
                uv.put(textureCoordinates).position(0);
                initialGeometry = false;
            }
            if (frame.getTimestamp() != 0) drawCamera();
            long now = System.nanoTime();
            if (now < nextDelivery) return;
            nextDelivery = now + 30_000_000L;
            Camera camera = frame.getCamera();
            if (camera.getTrackingState() != TrackingState.TRACKING) {
                owner.publishFrame(sessionId, "null");
                return;
            }
            camera.getDisplayOrientedPose().toMatrix(pose, 0);
            camera.getProjectionMatrix(projection, 0, .008f, 80f);
            float[] hit = surfacePoint(frame);
            String tracked = "null";
            if (anchor != null && anchor.getTrackingState() == TrackingState.TRACKING) {
                Pose position = anchor.getPose();
                tracked = "[" + anchorId + "," + position.tx() + "," + position.ty() + "," + position.tz() + "]";
            }
            owner.publishFrame(sessionId, "{\"pose\":" + Arrays.toString(pose) + ",\"projection\":"
                + Arrays.toString(projection) + ",\"hit\":" + (hit == null ? "null" : Arrays.toString(hit))
                + ",\"anchor\":" + tracked + "}");
        } catch (Exception error) {
            failed = true;
            Log.e("FormaAR", "Camera frame failed", error);
            owner.cameraFailed(sessionId, "Камера прервалась. Попробуйте открыть AR ещё раз.");
        }
    }

    private float[] surfacePoint(Frame frame) {
        Pose candidate = null;
        for (HitResult result : frame.hitTest(width * .5f, height * .5f)) {
            Pose point = result.getHitPose();
            if (result.getTrackable() instanceof Plane) {
                Plane plane = (Plane) result.getTrackable();
                if (plane.getType() == Plane.Type.HORIZONTAL_UPWARD_FACING && plane.isPoseInPolygon(point)) {
                    return point.getTranslation();
                }
            } else if (candidate == null && result.getTrackable() instanceof Point
                    && ((Point) result.getTrackable()).getOrientationMode() == Point.OrientationMode.ESTIMATED_SURFACE_NORMAL) {
                point.getTransformedAxis(1, 1, normal, 0);
                if (normal[1] >= .64f) candidate = point;
            }
        }
        return candidate == null ? null : candidate.getTranslation();
    }

    private void drawCamera() {
        GLES20.glUseProgram(program);
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texture);
        GLES20.glEnableVertexAttribArray(positionAttribute);
        GLES20.glVertexAttribPointer(positionAttribute, 2, GLES20.GL_FLOAT, false, 0, corners);
        GLES20.glEnableVertexAttribArray(uvAttribute);
        GLES20.glVertexAttribPointer(uvAttribute, 2, GLES20.GL_FLOAT, false, 0, uv);
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
        GLES20.glDisableVertexAttribArray(positionAttribute);
        GLES20.glDisableVertexAttribArray(uvAttribute);
    }

    private static FloatBuffer buffer(int size) {
        return ByteBuffer.allocateDirect(size * Float.BYTES).order(ByteOrder.nativeOrder()).asFloatBuffer();
    }

    private static int linkProgram() {
        int vertex = shader(GLES20.GL_VERTEX_SHADER, VERTEX);
        int fragment = shader(GLES20.GL_FRAGMENT_SHADER, FRAGMENT);
        int id = GLES20.glCreateProgram();
        GLES20.glAttachShader(id, vertex);
        GLES20.glAttachShader(id, fragment);
        GLES20.glLinkProgram(id);
        GLES20.glDeleteShader(vertex);
        GLES20.glDeleteShader(fragment);
        int[] result = new int[1];
        GLES20.glGetProgramiv(id, GLES20.GL_LINK_STATUS, result, 0);
        if (result[0] == 0) throw new IllegalStateException(GLES20.glGetProgramInfoLog(id));
        return id;
    }

    private static int shader(int type, String source) {
        int id = GLES20.glCreateShader(type);
        GLES20.glShaderSource(id, source);
        GLES20.glCompileShader(id);
        int[] result = new int[1];
        GLES20.glGetShaderiv(id, GLES20.GL_COMPILE_STATUS, result, 0);
        if (result[0] == 0) throw new IllegalStateException(GLES20.glGetShaderInfoLog(id));
        return id;
    }
}

package ai.nutritrack.infrastructure;

import java.util.List;
import software.amazon.awscdk.App;
import software.amazon.awscdk.CfnOutput;
import software.amazon.awscdk.Duration;
import software.amazon.awscdk.Environment;
import software.amazon.awscdk.RemovalPolicy;
import software.amazon.awscdk.Stack;
import software.amazon.awscdk.StackProps;
import software.amazon.awscdk.services.s3.BlockPublicAccess;
import software.amazon.awscdk.services.s3.Bucket;
import software.amazon.awscdk.services.s3.BucketEncryption;
import software.amazon.awscdk.services.s3.LifecycleRule;
import software.amazon.awscdk.services.s3.ObjectOwnership;

public final class StorageApp {
    private StorageApp() {}

    public static void main(String[] args) {
        App app = new App();
        Stack stack = new Stack(app, "NutriTrackMedia", StackProps.builder()
            .env(Environment.builder().region("ap-south-1").build()).build());
        Bucket media = Bucket.Builder.create(stack, "MealMedia")
            .blockPublicAccess(BlockPublicAccess.BLOCK_ALL)
            .objectOwnership(ObjectOwnership.BUCKET_OWNER_ENFORCED)
            .encryption(BucketEncryption.S3_MANAGED)
            .enforceSsl(true)
            .removalPolicy(RemovalPolicy.RETAIN)
            .lifecycleRules(List.of(LifecycleRule.builder()
                .id("ExpirePilotMedia")
                .expiration(Duration.days(30))
                .abortIncompleteMultipartUploadAfter(Duration.days(1))
                .build()))
            .build();
        CfnOutput.Builder.create(stack, "MealMediaBucket").value(media.getBucketName()).build();
        PilotMonitoring.define(app);
        app.synth();
    }
}

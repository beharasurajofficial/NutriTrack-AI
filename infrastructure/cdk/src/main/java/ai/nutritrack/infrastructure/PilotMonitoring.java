package ai.nutritrack.infrastructure;

import java.util.List;
import software.amazon.awscdk.*;
import software.amazon.awscdk.services.cloudwatch.CfnAlarm;
import software.amazon.awscdk.services.sns.CfnSubscription;
import software.amazon.awscdk.services.sns.CfnTopic;

final class PilotMonitoring {
    private PilotMonitoring() {}

    static void define(App app) {
        Stack stack = new Stack(app, "NutriTrackPilotMonitoring", StackProps.builder()
            .env(Environment.builder().account("054041090758").region("us-east-1").build())
            .synthesizer(new BootstraplessSynthesizer()).build());
        CfnParameter recipient = CfnParameter.Builder.create(stack, "AlertEmail")
            .type("String").description("Verified operations email subscription recipient").build();
        CfnParameter instance = CfnParameter.Builder.create(stack, "InstanceId")
            .type("AWS::EC2::Instance::Id").description("Existing pilot instance").build();
        CfnTopic topic = CfnTopic.Builder.create(stack, "OperationsTopic")
            .topicName("NutriTrack-Pilot-Operations").build();
        CfnSubscription.Builder.create(stack, "OperationsEmail")
            .protocol("email").endpoint(recipient.getValueAsString()).topicArn(topic.getRef()).build();

        var dimensions = List.of(CfnAlarm.DimensionProperty.builder()
            .name("InstanceId").value(instance.getValueAsString()).build());
        CfnAlarm.Builder.create(stack, "InstanceHealth")
            .alarmName("NutriTrack-Pilot-InstanceHealth").alarmDescription("EC2 status check failure")
            .namespace("AWS/EC2").metricName("StatusCheckFailed").dimensions(dimensions)
            .statistic("Maximum").period(300).evaluationPeriods(2).datapointsToAlarm(2)
            .threshold(1).comparisonOperator("GreaterThanOrEqualToThreshold")
            .treatMissingData("breaching").alarmActions(List.of(topic.getRef())).build();
        CfnAlarm.Builder.create(stack, "CpuPressure")
            .alarmName("NutriTrack-Pilot-CpuPressure").alarmDescription("Sustained CPU pressure on pilot")
            .namespace("AWS/EC2").metricName("CPUUtilization").dimensions(dimensions)
            .statistic("Average").period(300).evaluationPeriods(3).datapointsToAlarm(3)
            .threshold(85).comparisonOperator("GreaterThanThreshold")
            .treatMissingData("notBreaching").alarmActions(List.of(topic.getRef())).build();
    }
}
